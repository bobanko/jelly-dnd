// Campaign order. Map files remain JSON.
const catalog = {
  version: 1,
  // The network lobbies: small rooms where everybody gathers and walks onto a colour pad.
  // One for two (a jelly per machine) and one for four (a jelly per set of keys pressed).
  lobby: 'lobby.json',
  lobby4: 'lobby-4.json',
  // The campaign, for two players.
  standard: [
    '01-first-steps.json',
    '02-helping-hands.json',
    '03-true-colors.json',
    'hello-big-box.json',
    '04-through-the-rift.json',
    'coworking.json',
    'against-the-flow.json',
    'bodyguards.json',
    'crate-expectations.json',
    //"05-sunken-sanctum.json"
  ],
  extra: [
    {
      subcat: 'own unsorted',
      levels: ['ds-28-reimagined.json', 'ds-38-wip.json'],
    },
    {
      subcat: 'gem',
      levels: ['gem-barrel-express.json', 'gem-mine-lift.json', 'gem-crystal-sanctum.json'],
    },
    {
      subcat: 'жпт',
      levels: ['gpt-gaze-relay.json', 'gpt-split-vigil.json', 'gpt-eye-of-storm.json'],
    },
    {
      subcat: 'claude',
      levels: [
        'claude-counterweight.json',
        'claude-ring-road.json',
        'claude-green-wave.json',
        'claude-crossfire.json',
        'claude-shooting-gallery.json',
        'first-shift.json',
        'double-shift.json',
      ],
    },
    // Levels for four: a list of their own, apart from the campaign for two. Kept after the
    // others, so the numbers of the extra levels before them (extra-1, extra-2…) stay as they were.
    {
      players: 4,
      levels: [
        'collateral-damage.json',
        'ds-04-easy.json',
        'ds-hz-1.json',
        'ds-hz-1-custom-hard.json',
        'ds-10-semidone.json',
        'ds-3-broken.json',
      ],
    },
    // Everything else in levels/ that was nowhere in the game: drafts and tests, any number of
    // players. Last, so no other numbers move. Not here: soko2-2.json (fails the level check:
    // no amber finish) and бочки-тест.json (the loader takes Latin file names only).
    {
      subcat: 'остальные',
      levels: [
        '05-sunken-sanctum.json',
        'beholder-guardians.json',
        'death-27.json',
        'draft-1.json',
        'ds-04.json',
        'ds-39-wipx.json',
        'grid-test.json',
        'test-dungeon.json',
      ],
    },
  ],
};
export const { version, lobby, lobby4, standard, extra } = catalog;
