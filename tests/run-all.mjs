import { runOmokTests } from './test-omok.mjs';
import { runGasSimTests } from './test-gas-sim.mjs';
import { run121GamesStressTests } from './test-121-games.mjs';
import { runGameplayRuleTests } from './test-gameplay-rules.mjs';

const omokCount = runOmokTests();
const gasCount = runGasSimTests();
const gameplayCount = await runGameplayRuleTests();
const gamesCount = run121GamesStressTests();

console.log(`\nALL TESTS PASSED: ${omokCount + gasCount + gameplayCount} core/GAS/gameplay scenarios + ${gamesCount} full game lifecycle stress checks.`);
