import { ApiError } from "@/api/client";
import {
  BADGE_EARNINGS_PAGE_SIZE,
  BadgeEarningsApi,
} from "@/api/endpoints/badge-earnings";
import { useInfiniteQuery } from "@tanstack/react-query";

export function useBadgeEarnings() {
  return useInfiniteQuery({
    queryKey: ["badge-earnings"],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      BadgeEarningsApi.getSummary({
        page: pageParam,
        limit: BADGE_EARNINGS_PAGE_SIZE,
        order: "desc",
      }),
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.badges.length === 0) {
        return undefined;
      }

      const loadedCount = allPages.reduce(
        (count, page) => count + page.badges.length,
        0,
      );

      return loadedCount < lastPage.total ? lastPage.page + 1 : undefined;
    },
    retry: (failureCount, error) => {
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500
      ) {
        return false;
      }
      return failureCount < 3;
    },
  });
}
