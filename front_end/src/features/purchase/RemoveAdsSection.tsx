import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';

import { IS_PURCHASE_SUPPORTED } from './constants';
import { useRemoveAds } from './RemoveAdsProvider';

/**
 * 마이페이지 "광고 제거" 영역
 * - 미구매: [광고 제거 ₩가격] 버튼 + 구매 복원
 *   (Play 에서 가격을 못 받으면 '준비 중'으로 비활성)
 * - 구매: "광고 없이 이용 중" 표시 + 구매 복원
 * Android 에서만 보인다.
 */
export const RemoveAdsSection = ({ iconColor }: { iconColor: string }) => {
  const { adsRemoved, price, busy, buyRemoveAds, restorePurchases } =
    useRemoveAds();

  if (!IS_PURCHASE_SUPPORTED) return null;

  return (
    <View className="pb-6">
      <View className="pb-4 px-4 flex-row items-center gap-2.5">
        <MaterialIcons name="block" size={20} color={iconColor} />
        <Text className="text-base font-semibold text-gray-900 dark:text-white">
          광고 제거
        </Text>
      </View>
      <View className="mx-4 bg-white dark:bg-gray-800 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 shadow-sm">
        {adsRemoved ? (
          <View className="min-h-[54px] px-4 py-3 flex-row items-center border-b border-gray-200 dark:border-gray-700">
            <Text className="text-[15px] text-gray-900 dark:text-white font-bold">
              광고 없이 이용 중이에요
            </Text>
          </View>
        ) : (
          <TouchableOpacity
            className="min-h-[54px] px-4 py-3 flex-row justify-between items-center border-b border-gray-200 dark:border-gray-700"
            activeOpacity={0.7}
            disabled={busy || !price}
            onPress={buyRemoveAds}
          >
            <View className="flex-1 pr-3">
              <Text className="text-[15px] text-gray-900 dark:text-white font-bold">
                한 번 결제로 평생 광고 제거
              </Text>
              <Text className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                홈 광고가 사라지고 AI 리포트를 광고 없이 볼 수 있어요
              </Text>
            </View>
            {busy ? (
              <ActivityIndicator size="small" />
            ) : (
              <View
                className={`rounded-md px-3 py-1.5 ${
                  price ? 'bg-blue-500 dark:bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
                }`}
              >
                <Text className="text-white text-sm font-semibold">
                  {price ?? '준비 중'}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        )}
        <TouchableOpacity
          className="min-h-[48px] px-4 py-3 flex-row justify-between items-center"
          activeOpacity={0.7}
          disabled={busy}
          onPress={restorePurchases}
        >
          <Text className="text-sm font-medium text-gray-900 dark:text-white">
            구매 복원
          </Text>
          <MaterialIcons name="chevron-right" size={20} color={iconColor} />
        </TouchableOpacity>
      </View>
    </View>
  );
};
