import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import messaging from '@react-native-firebase/messaging';
import {
  getTrackingPermissionsAsync,
  PermissionStatus,
  requestTrackingPermissionsAsync,
} from 'expo-tracking-transparency';
import { AppState, Platform, TouchableOpacity, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import mobileAds from 'react-native-google-mobile-ads';
import '../global.css';
import { AuthGateProvider, useAuthGate } from '../src/features/auth';
import { RemoveAdsProvider } from '../src/features/purchase';
import {
  useAllBrokers,
  useBrokerRankingRecentYear,
  useTodayIpo,
} from '../src/features/ipo/hooks/useIpoQueries';
import { AnimatedSplash, IconSymbol, ToastProvider } from '../src/shared';
import { registerQueryClient } from '../src/shared/api/client';
import { useScreenTracking } from '../src/shared/analytics/screen-tracking';
import { useInAppUpdate } from '../src/shared/hooks/use-in-app-update';
import { useColorScheme } from '../src/shared/hooks/use-color-scheme';

const queryClient = new QueryClient();
// axios 인터셉터에서 401 발생 시 React Query 캐시를 정리할 수 있도록 주입
registerQueryClient(queryClient);

// 네이티브 스플래시를 수동으로 내릴 때까지 유지 (JS 애니메이션 스플래시로 자연스럽게 인계)
SplashScreen.preventAutoHideAsync().catch(() => {});

export const unstable_settings = {
  anchor: '(tabs)',
};

// 데이터가 느리거나 실패해도 스플래시가 무한 대기하지 않도록 하는 폴백(ms)
const SPLASH_MAX_WAIT_MS = 5000;

/**
 * 스플래시 게이트.
 * - 인증 부트스트랩(useAuthGate.isAuthReady) + 홈 첫 데이터(오늘의 공모주·증권사 순위·전체 증권사)가
 *   모두 준비될 때까지 애니메이션 스플래시를 덮어준다.
 * - 여기서 홈 쿼리를 미리 구독(prefetch)하므로, 스플래시가 사라질 때 홈은 캐시를 재사용 → 추가 로딩 없음.
 * - 최대 5초 폴백: API가 느리거나 죽어도 스플래시가 멈추지 않게 한다.
 * AuthGateProvider/QueryClientProvider 내부에서만 동작하므로 별도 컴포넌트로 분리.
 */
function SplashOverlay() {
  const { isAuthReady } = useAuthGate();
  // 홈과 동일한 queryKey로 미리 로딩 → 캐시 공유
  const { data: todayIpo } = useTodayIpo();
  const { data: brokerRanking } = useBrokerRankingRecentYear();
  const { data: allBrokers } = useAllBrokers();

  const [hidden, setHidden] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  // JS 스플래시가 첫 페인트된 뒤 네이티브 스플래시를 내림 → 흰 플래시 방지
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  // 최대 대기 시간 폴백
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), SPLASH_MAX_WAIT_MS);
    return () => clearTimeout(t);
  }, []);

  const dataReady = !!todayIpo && !!brokerRanking && !!allBrokers;
  const loading = !isAuthReady || (!dataReady && !timedOut);

  if (hidden) return null;
  return (
    <AnimatedSplash loading={loading} onHidden={() => setHidden(true)} />
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  // 화면 조회 기록(Firebase Analytics) — 어느 화면까지 보는지 확인용, 실패해도 앱 동작엔 영향 없음
  useScreenTracking();

  // 새 버전이 있으면 Play 업데이트 창 띄우기 (Android, 하루 한 번)
  useInAppUpdate();

  // 포그라운드에서 FCM 메시지 수신 시 알림 표시 (iOS)
  useEffect(() => {
    const unsubscribe = messaging().onMessage(async (_remoteMessage) => {
      // Android: FCM이 자동으로 알림 표시
      // iOS: 포그라운드에서 알림 표시 허용
    });
    return unsubscribe;
  }, []);

  // ATT(App Tracking Transparency) 권한 요청 후 AdMob 초기화
  // iOS: requestTrackingPermissionsAsync는 init보다 먼저 호출해야 IDFA 기반 맞춤 광고가 동작.
  //      ATT 팝업은 앱이 active 상태일 때만 표시되므로 active를 보장한 뒤 호출.
  useEffect(() => {
    let cancelled = false;

    const waitUntilActive = () =>
      new Promise<void>((resolve) => {
        if (AppState.currentState === 'active') {
          resolve();
          return;
        }
        const sub = AppState.addEventListener('change', (state) => {
          if (state === 'active') {
            sub.remove();
            resolve();
          }
        });
      });

    const run = async () => {
      try {
        // iOS에서만 ATT 요청 (Android는 해당 없음)
        if (Platform.OS === 'ios') {
          await waitUntilActive();
          if (cancelled) return;

          const { status } = await getTrackingPermissionsAsync();
          // 아직 미결정일 때만 팝업 표시 (이미 응답했으면 시스템이 팝업을 띄우지 않음)
          if (status === PermissionStatus.UNDETERMINED) {
            const result = await requestTrackingPermissionsAsync();
            if (__DEV__) {
              console.log('[att] tracking status:', result.status);
            }
          }
          if (cancelled) return;
        }

        await mobileAds().initialize();
        if (__DEV__) {
          console.log('[ads] mobile ads initialized');
        }
      } catch (e) {
        if (__DEV__) {
          console.log('[att/ads] error', e);
        }
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthGateProvider>
            <RemoveAdsProvider>
            <ThemeProvider
              value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}
            >
              <ToastProvider>
                <View
                  style={{
                    flex: 1,
                    width: '100%',
                    alignSelf: 'center',
                  }}
                >
                  <Stack>
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen
                    name="ipo/ai-report"
                    options={({ navigation }) => ({
                      title: 'AI 분석',
                      headerLeft: () => {
                        const isDark = colorScheme === 'dark';
                        return (
                          <TouchableOpacity
                            onPress={() => navigation.goBack()}
                            style={{ paddingRight: 8 }}
                          >
                            <IconSymbol
                              name="chevron.left"
                              size={28}
                              color={isDark ? '#fff' : '#000'}
                            />
                          </TouchableOpacity>
                        );
                      },
                    })}
                  />
                  <Stack.Screen
                    name="ipo/[codeId]"
                    options={({ navigation }) => ({
                      title: '공모주 상세',
                      headerLeft: () => {
                        const isDark = colorScheme === 'dark';
                        return (
                          <TouchableOpacity
                            onPress={() => navigation.goBack()}
                            style={{
                              paddingRight: 8,
                            }}
                          >
                            <IconSymbol
                              name="chevron.left"
                              size={28}
                              color={isDark ? '#fff' : '#000'}
                            />
                          </TouchableOpacity>
                        );
                      },
                    })}
                  />
                  <Stack.Screen
                    name="withdraw"
                    options={({ navigation }) => ({
                      title: '회원 탈퇴',
                      headerLeft: () => {
                        const isDark = colorScheme === 'dark';
                        return (
                          <TouchableOpacity
                            onPress={() => navigation.goBack()}
                            style={{ paddingRight: 8 }}
                          >
                            <IconSymbol
                              name="chevron.left"
                              size={28}
                              color={isDark ? '#fff' : '#000'}
                            />
                          </TouchableOpacity>
                        );
                      },
                    })}
                  />
                </Stack>
                </View>
                <StatusBar style="auto" translucent={false} />
                <SplashOverlay />
              </ToastProvider>
            </ThemeProvider>
            </RemoveAdsProvider>
          </AuthGateProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
