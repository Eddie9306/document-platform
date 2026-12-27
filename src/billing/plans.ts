import type { Plan } from "@prisma/client";
export const MiB = 1024 ** 2;
export const GiB = 1024 ** 3;

export const billingCadence = "monthly";
export const pricing = {
  FREE: { name: "Free", baseCents: 0, seatCents: null },
  PRO: { name: "Professional", baseCents: 2900, seatCents: 1000 },
  TEAM: { name: "Team", baseCents: 5900, seatCents: 800 },
} as const satisfies Record<
  Plan,
  { name: string; baseCents: number; seatCents: number | null }
>;

export const entitlements = {
  FREE: {
    documents: 50,
    storage: GiB,
    fileSize: 25 * MiB,
    seats: 1,
    rooms: 1,
    requests: 3,
    historyDays: 30,
    advancedAnalytics: false,
    customBranding: false,
    removeProductBadge: false,
  },
  PRO: {
    documents: 250,
    storage: 20 * GiB,
    fileSize: 50 * MiB,
    seats: 2,
    rooms: 5,
    requests: 20,
    historyDays: 365,
    advancedAnalytics: true,
    customBranding: true,
    removeProductBadge: true,
  },
  TEAM: {
    documents: 1000,
    storage: 50 * GiB,
    fileSize: 100 * MiB,
    seats: 5,
    rooms: 25,
    requests: 50,
    historyDays: 365,
    advancedAnalytics: true,
    customBranding: true,
    removeProductBadge: true,
  },
} as const satisfies Record<Plan, object>;

export function seatCapacity(plan: Plan, additionalSeats: number) {
  return entitlements[plan].seats + (plan === "FREE" ? 0 : additionalSeats);
}
export function monthlyCents(plan: Plan, additionalSeats: number) {
  return (
    pricing[plan].baseCents + (pricing[plan].seatCents ?? 0) * additionalSeats
  );
}
