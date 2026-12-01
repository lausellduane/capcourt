/**
 * A cap on how often something may happen in one day, for the parts of the
 * server that cost money or a lot of work when anyone on the internet can
 * reach it. The count is for everyone together, is kept in memory, and
 * starts again at midnight UTC and whenever the server restarts.
 */
export interface Allowance {
  /** Whether there is any left today. */
  left(): boolean;
  /** Uses one up. */
  take(): void;
  /** How many have been used today. */
  used(): number;
  max: number;
}

const DAY = 86_400_000;

/** `max` uses a day; 0 or less means no cap. */
export function dailyAllowance(max: number, now: () => number = Date.now): Allowance {
  let day = Math.floor(now() / DAY);
  let count = 0;
  const today = () => {
    const current = Math.floor(now() / DAY);
    if (current !== day) {
      day = current;
      count = 0;
    }
  };
  return {
    max,
    left: () => {
      today();
      return max <= 0 || count < max;
    },
    take: () => {
      today();
      count++;
    },
    used: () => {
      today();
      return count;
    },
  };
}

/** A whole number from an environment variable, or the fallback if it is missing or not one. */
export function numberFrom(value: string | undefined, fallback: number): number {
  const number = Number(value);
  return value !== undefined && value.trim() !== '' && Number.isInteger(number) && number >= 0 ? number : fallback;
}
