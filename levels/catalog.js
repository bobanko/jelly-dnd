// Campaign order. Map files remain JSON.
const catalog = {
  version: 1,
  // The network lobby: a small room where everybody gathers and walks onto a colour pad.
  lobby: 'lobby.json',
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
    'collateral-damage.json',
    //"05-sunken-sanctum.json"
  ],
  extra: [
    {
      subcat: 'own unsorted',
      levels: [
        'ds-28-reimagined.json',
        'ds-38-wip.json',
        'ds-3-broken.json',
        'ds-04-easy.json',
        'ds-10-semidone.json',
        'ds-hz-1-custom-hard.json',
        'ds-hz-1.json',
      ],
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
  ],
};
export const { version, lobby, standard, extra } = catalog;
