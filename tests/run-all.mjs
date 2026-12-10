import { runOmokTests } from './test-omok.mjs';
import { runGasSimTests } from './test-gas-sim.mjs';
import { run121GamesStressTests } from './test-121-games.mjs';
import { runGameplayRuleTests } from './test-gameplay-rules.mjs';
import { runAiBotTests } from './test-ai-bot.mjs';

const omokCount = runOmokTests();
const gasCount = runGasSimTests();
const gameplayCount = await runGameplayRuleTests();
const aiCount = runAiBotTests();
const gamesCount = run121GamesStressTests();

console.log(`\nALL TESTS PASSED: ${omokCount + gasCount + gameplayCount + aiCount} core/GAS/AI/gameplay scenarios + ${gamesCount} full game lifecycle stress checks.`);
