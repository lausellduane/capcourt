/**
 * What fans call players and places, beyond their names. A nickname only
 * counts if that player is in the league data, so a retired or traded-away
 * name can stay here without harm.
 */

/** Spoken nickname -> player id. Lowercase, no punctuation, no leading "the". */
export const PLAYER_NICKNAMES: Record<string, string> = {
  'greek freak': 'giannis-antetokounmpo',
  joker: 'nikola-jokic',
  wemby: 'victor-wembanyama',
  steph: 'stephen-curry',
  'chef curry': 'stephen-curry',
  dame: 'damian-lillard',
  'dame time': 'damian-lillard',
  spida: 'donovan-mitchell',
  book: 'devin-booker',
  klaw: 'kawhi-leonard',
  beard: 'james-harden',
  bron: 'lebron-james',
  lebron: 'lebron-james',
  'king james': 'lebron-james',
  ant: 'anthony-edwards',
  'ant man': 'anthony-edwards',
  'ant edwards': 'anthony-edwards',
  'jimmy buckets': 'jimmy-butler',
  'playoff jimmy': 'jimmy-butler',
  melo: 'lamelo-ball',
  'spicy p': 'pascal-siakam',
  'j dub': 'jalen-williams',
  jdub: 'jalen-williams',
  unicorn: 'kristaps-porzingis',
  brow: 'anthony-davis',
  'slim reaper': 'kevin-durant',
  'ice trae': 'trae-young',
  deuce: 'jayson-tatum',
  'point god': 'chris-paul',
  cp3: 'chris-paul',
  pg13: 'paul-george',
  'playoff p': 'paul-george',
  fox: 'deaaron-fox',
  swipa: 'deaaron-fox',
  sabas: 'domantas-sabonis',
  'big ragu': 'donte-divincenzo',
  'tyrese max': 'tyrese-maxey',
  hali: 'tyrese-haliburton',
  zion: 'zion-williamson',
  'air gordon': 'aaron-gordon',
};
