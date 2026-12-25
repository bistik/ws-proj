import type { BadgeEarningSummaryList } from "@/types/api";
import { apiClient } from "../client";

export const BADGE_EARNINGS_PAGE_SIZE = 20;

type BadgeEarningSummaryParams = {
  page: number;
  limit?: number;
  order?: "asc" | "desc";
};

export const BadgeEarningsApi = {
  getSummary: async ({
    page,
    limit = BADGE_EARNINGS_PAGE_SIZE,
    order = "desc",
  }: BadgeEarningSummaryParams) =>
    apiClient<BadgeEarningSummaryList>(
      `/api/v1/badge-earnings/summary?page=${page}&limit=${limit}&order=${order}`,
    ),
};
