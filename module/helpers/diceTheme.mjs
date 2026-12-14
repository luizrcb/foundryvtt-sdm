/**
 * The client's 3D dice for the system's own rolls: the chromatype colourset registered in Dice So
 * Nice ("WTF: Chromatype Dice", its colours picked by the Dice So Nice Chromatype Color setting).
 * A roll that names its own theme keeps it (hero, blood, tourist and oracle dice come as a
 * `[sdm-…]` flavor; a group's initiative sets the colourset on the term).
 */
export const CHROMATYPE_COLORSET = 'sdm-chromatype';

/** A die that already says which colourset to use: the term's colourset, or a `[sdm-…]` flavor. */
function namesItsOwnTheme(die) {
  const options = die?.options ?? {};
  if (options.colorset) return true;
  return typeof options.flavor === 'string' && options.flavor.startsWith('sdm-');
}

/** Put the client's chromatype on the roll's dice, leaving any theme the roll names itself. */
export function applyChromatypeDice(roll) {
  for (const die of roll?.dice ?? []) {
    if (namesItsOwnTheme(die)) continue;
    die.options ??= {};
    die.options.colorset = CHROMATYPE_COLORSET;
  }
  return roll;
}
