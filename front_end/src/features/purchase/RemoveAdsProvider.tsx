import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, AppState } from 'react-native';
import {
  ErrorCode,
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
} from 'react-native-iap';

import {
  IS_PURCHASE_SUPPORTED,
  REMOVE_ADS_SKU,
  REMOVE_ADS_STORAGE_KEY,
} from './constants';

type RemoveAdsContextValue = {
  /** 기기 저장값을 읽었는지 (읽기 전에는 광고를 띄우지 않는다) */
  ready: boolean;
  /** 광고 제거 구매 상태 */
  adsRemoved: boolean;
  /** 결제 기능 사용 가능 여부 (Android + Play 연결) */
  storeAvailable: boolean;
  /** Play에 등록된 가격 문자열 (예: ₩4,400) */
  price: string | null;
  /** 결제창 진행 중 / 복원 중 */
  busy: boolean;
  buyRemoveAds: () => Promise<void>;
  /** 구매 복원. 결과를 알림으로 보여준다 */
  restorePurchases: () => Promise<void>;
};

const RemoveAdsContext = createContext<RemoveAdsContextValue>({
  ready: true,
  adsRemoved: false,
  storeAvailable: false,
  price: null,
  busy: false,
  buyRemoveAds: async () => {},
  restorePurchases: async () => {},
});

const isRemoveAds = (p: Purchase) =>
  p.productId === REMOVE_ADS_SKU || p.id === REMOVE_ADS_SKU;

const saveOwned = async (owned: boolean) => {
  try {
    await AsyncStorage.setItem(REMOVE_ADS_STORAGE_KEY, owned ? '1' : '0');
  } catch (e) {
    if (__DEV__) console.log('[iap] save failed', e);
  }
};

/**
 * 광고 제거(평생) 결제 상태를 앱 전체에 제공한다.
 *
 * 동작
 * - 시작 시 기기 저장값으로 먼저 판단(오프라인 대비)
 * - Play 연결 후, 그리고 앱이 다시 앞으로 올 때마다 Play 구매 내역으로 다시 확인
 *   → 환불·취소되면 광고가 다시 나오고, 재설치해도 자동 복원
 * - 확인(acknowledge)이 안 된 구매는 finishTransaction 으로 확인 처리
 *   (3일 안에 확인하지 않으면 Play 가 자동 환불함)
 * - 대기(pending) 결제는 완료될 때까지 광고 제거하지 않음
 */
export const RemoveAdsProvider = ({ children }: { children: React.ReactNode }) => {
  const [ready, setReady] = useState(false);
  const [adsRemoved, setAdsRemoved] = useState(false);
  const [storeAvailable, setStoreAvailable] = useState(false);
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connectedRef = useRef(false);
  const refreshingRef = useRef(false);
  /** 사용자가 직접 누른 구매 진행 중인지 (완료 알림 표시용) */
  const buyingRef = useRef(false);

  const applyOwned = useCallback((owned: boolean) => {
    setAdsRemoved(owned);
    void saveOwned(owned);
  }, []);

  /** 확인 처리(acknowledge). 실패해도 다음 확인 때 다시 시도된다 */
  const acknowledge = useCallback(async (purchase: Purchase) => {
    if ('isAcknowledgedAndroid' in purchase && purchase.isAcknowledgedAndroid) {
      return;
    }
    try {
      await finishTransaction({ purchase, isConsumable: false });
    } catch (e) {
      if (__DEV__) console.log('[iap] finishTransaction failed', e);
    }
  }, []);

  /**
   * Play 구매 내역으로 다시 확인.
   * @returns 확인 성공 시 소유 여부, 실패 시 null (기존 상태 유지)
   */
  const refreshFromStore = useCallback(async (): Promise<boolean | null> => {
    if (!connectedRef.current || refreshingRef.current) return null;
    refreshingRef.current = true;
    try {
      const purchases = await getAvailablePurchases();
      const mine = (purchases ?? []).filter(isRemoveAds);
      const owned = mine.find((p) => p.purchaseState === 'purchased');
      if (owned) await acknowledge(owned);
      applyOwned(!!owned);
      return !!owned;
    } catch (e) {
      if (__DEV__) console.log('[iap] getAvailablePurchases failed', e);
      return null;
    } finally {
      refreshingRef.current = false;
    }
  }, [acknowledge, applyOwned]);

  // 1) 기기 저장값 먼저
  useEffect(() => {
    AsyncStorage.getItem(REMOVE_ADS_STORAGE_KEY)
      .then((v) => setAdsRemoved(v === '1'))
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  // 2) Play 연결 + 구매 리스너
  useEffect(() => {
    if (!IS_PURCHASE_SUPPORTED) return;
    let cancelled = false;

    const updatedSub = purchaseUpdatedListener(async (purchase) => {
      if (!isRemoveAds(purchase)) return;
      if (purchase.purchaseState === 'pending') {
        setBusy(false);
        if (buyingRef.current) {
          buyingRef.current = false;
          Alert.alert(
            '결제 대기 중',
            '결제가 완료되면 광고가 자동으로 사라져요.',
          );
        }
        return;
      }
      if (purchase.purchaseState !== 'purchased') return;
      await acknowledge(purchase);
      applyOwned(true);
      setBusy(false);
      if (buyingRef.current) {
        buyingRef.current = false;
        Alert.alert('광고 제거 완료', '이제 광고 없이 이용할 수 있어요.');
      }
    });

    const errorSub = purchaseErrorListener(async (error) => {
      setBusy(false);
      const wasBuying = buyingRef.current;
      buyingRef.current = false;
      if (error.code === ErrorCode.UserCancelled) return;
      if (error.code === ErrorCode.AlreadyOwned) {
        // 이미 구매한 계정: 내역을 다시 읽어 복원
        await refreshFromStore();
        if (wasBuying) {
          Alert.alert('이미 구매했어요', '광고 제거가 복원되었어요.');
        }
        return;
      }
      if (wasBuying) {
        Alert.alert(
          '결제하지 못했어요',
          '잠시 후 다시 시도해주세요.',
        );
      }
      if (__DEV__) console.log('[iap] purchase error', error);
    });

    (async () => {
      try {
        const ok = await initConnection();
        if (cancelled || !ok) return;
        connectedRef.current = true;
        setStoreAvailable(true);

        try {
          const products = await fetchProducts({
            skus: [REMOVE_ADS_SKU],
            type: 'in-app',
          });
          const product = (products ?? []).find(
            (p) => p.id === REMOVE_ADS_SKU,
          );
          if (!cancelled && product) setPrice(product.displayPrice ?? null);
        } catch (e) {
          if (__DEV__) console.log('[iap] fetchProducts failed', e);
        }

        if (!cancelled) await refreshFromStore();
      } catch (e) {
        // Play 스토어가 없는 기기 등: 저장값 그대로 사용
        if (__DEV__) console.log('[iap] initConnection failed', e);
      }
    })();

    // 앱이 다시 앞으로 오면 재확인 (환불·대기결제 완료 반영)
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshFromStore();
    });

    return () => {
      cancelled = true;
      updatedSub.remove();
      errorSub.remove();
      appStateSub.remove();
      connectedRef.current = false;
      void endConnection().catch(() => {});
    };
  }, [acknowledge, applyOwned, refreshFromStore]);

  const buyRemoveAds = useCallback(async () => {
    if (!connectedRef.current) {
      Alert.alert(
        '결제를 사용할 수 없어요',
        'Play 스토어 연결을 확인한 뒤 다시 시도해주세요.',
      );
      return;
    }
    if (busy) return;
    setBusy(true);
    buyingRef.current = true;
    try {
      await requestPurchase({
        type: 'in-app',
        request: { google: { skus: [REMOVE_ADS_SKU] } },
      });
      // 결과는 purchaseUpdatedListener / purchaseErrorListener 로 들어온다
    } catch (e) {
      setBusy(false);
      buyingRef.current = false;
      if (__DEV__) console.log('[iap] requestPurchase threw', e);
    }
  }, [busy]);

  const restorePurchases = useCallback(async () => {
    if (!connectedRef.current) {
      Alert.alert(
        '복원할 수 없어요',
        'Play 스토어 연결을 확인한 뒤 다시 시도해주세요.',
      );
      return;
    }
    setBusy(true);
    const owned = await refreshFromStore();
    setBusy(false);
    if (owned === null) {
      Alert.alert('복원하지 못했어요', '잠시 후 다시 시도해주세요.');
    } else if (owned) {
      Alert.alert('복원 완료', '광고 제거가 적용되었어요.');
    } else {
      Alert.alert(
        '구매 내역이 없어요',
        '광고 제거를 결제한 Google 계정으로 Play 스토어에 로그인되어 있는지 확인해주세요.',
      );
    }
  }, [refreshFromStore]);

  const value = useMemo(
    () => ({
      ready,
      adsRemoved,
      storeAvailable,
      price,
      busy,
      buyRemoveAds,
      restorePurchases,
    }),
    [ready, adsRemoved, storeAvailable, price, busy, buyRemoveAds, restorePurchases],
  );

  return (
    <RemoveAdsContext.Provider value={value}>
      {children}
    </RemoveAdsContext.Provider>
  );
};

export const useRemoveAds = () => useContext(RemoveAdsContext);
