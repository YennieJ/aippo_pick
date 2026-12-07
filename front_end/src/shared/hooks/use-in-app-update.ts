import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ExpoInAppUpdates from 'expo-in-app-updates';
import { useEffect } from 'react';
import { Platform } from 'react-native';

const LAST_PROMPT_KEY = '@aippopick/in-app-update-last-prompt';
// 사용자가 '나중에'를 눌러도 매번 뜨지 않도록 하루에 한 번만 띄운다
const PROMPT_INTERVAL_MS = 24 * 60 * 60 * 1000;
// 앱 시작 직후(스플래시·광고 초기화)와 겹치지 않게 잠깐 기다린다
const START_DELAY_MS = 4000;

/**
 * Play 스토어에 새 버전이 있으면 Google Play 기본 업데이트 창(유연한 업데이트)을 띄운다.
 * - Android 전용. iOS·웹은 아무것도 하지 않음.
 * - 하루 한 번만. 확인 실패(스토어 미설치, 사이드로드 등)는 조용히 무시.
 * - 다운로드가 끝나면 앱이 다시 시작되며 설치된다.
 */
export function useInAppUpdate() {
  useEffect(() => {
    if (Platform.OS !== 'android' || __DEV__) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const last = Number((await AsyncStorage.getItem(LAST_PROMPT_KEY)) ?? 0);
        if (Date.now() - last < PROMPT_INTERVAL_MS) return;

        const info = await ExpoInAppUpdates.checkForUpdate();
        if (cancelled || !info.updateAvailable || info.updateInProgress) return;
        if (!info.flexibleAllowed) return;

        await AsyncStorage.setItem(LAST_PROMPT_KEY, String(Date.now()));
        await ExpoInAppUpdates.startUpdate(false);
      } catch {
        // 업데이트 확인 실패는 앱 사용에 영향 없음
      }
    }, START_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
}
