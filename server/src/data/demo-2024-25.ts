import type { League } from '../types.ts';

// Demo league: the three teams in the February 2025 Doncic–Davis trade, as
// they stood just before it. This is a hand-built slice for proving the
// engine, not a full or current dataset.
//
// Player salaries are the 2024-25 cap hits. Team totals are approximate:
// the Lakers were reported about $3.5M below the second apron and the
// Mavericks about $526K below the first apron (where they were hard-capped);
// the Jazz total is a placeholder for "over the cap, far below the aprons".
// Rosters and picks list only what the trade and the tests need. Anthony
// Davis's trade bonus is left out; he reportedly waived it.
export const demoLeague: League = {
  season: '2024-25',
  teams: {
    LAL: {
      id: 'LAL',
      name: 'Los Angeles Lakers',
      teamSalary: 185_431_000,
      hardCap: 'second',
      roster: [
        { id: 'anthony-davis', name: 'Anthony Davis', aliases: ['the Brow'], salary: 43_219_440 },
        { id: 'max-christie', name: 'Max Christie', salary: 7_142_857 },
        { id: 'jalen-hood-schifino', name: 'Jalen Hood-Schifino', salary: 3_879_840 },
        { id: 'rui-hachimura', name: 'Rui Hachimura', salary: 17_000_000 },
        { id: 'gabe-vincent', name: 'Gabe Vincent', salary: 11_000_000 },
      ],
      // First-round picks the Lakers could count on, plus the second sent to Utah.
      // 2025 and (protected) 2027 firsts were already owed elsewhere.
      picks: [
        { year: 2026, round: 1, originalTeam: 'LAL' },
        { year: 2028, round: 1, originalTeam: 'LAL' },
        { year: 2029, round: 1, originalTeam: 'LAL' },
        { year: 2030, round: 1, originalTeam: 'LAL' },
        { year: 2031, round: 1, originalTeam: 'LAL' },
        { year: 2025, round: 2, originalTeam: 'LAC' },
      ],
    },
    DAL: {
      id: 'DAL',
      name: 'Dallas Mavericks',
      teamSalary: 177_606_000,
      hardCap: 'first',
      roster: [
        { id: 'luka-doncic', name: 'Luka Doncic', salary: 43_031_940 },
        { id: 'maxi-kleber', name: 'Maxi Kleber', salary: 11_000_000 },
        { id: 'markieff-morris', name: 'Markieff Morris', salary: 2_087_519, minimumContract: true },
      ],
    },
    UTA: {
      id: 'UTA',
      name: 'Utah Jazz',
      teamSalary: 150_000_000,
      roster: [],
      tradeExceptions: [{ label: 'Room exception', amount: 7_983_000 }],
    },
  },
};
