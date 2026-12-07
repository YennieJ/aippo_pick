import { Platform } from 'react-native';

/**
 * 광고 제거(평생, 한 번 결제) 상품 ID
 * - Play Console > 수익 창출 > 인앱 상품에 같은 ID로 "일회성 관리형 상품"을 만들어야 한다.
 */
export const REMOVE_ADS_SKU = 'remove_ads';

/** 기기에 저장해 두는 광고 제거 상태 키 (오프라인에서도 유지) */
export const REMOVE_ADS_STORAGE_KEY = 'remove_ads_owned_v1';

/** 지금은 Google Play 결제만 지원 (iOS 보류) */
export const IS_PURCHASE_SUPPORTED = Platform.OS === 'android';
