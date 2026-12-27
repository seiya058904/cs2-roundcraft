import {newWorld} from '../src/data/index.ts';
import {createSeries,autoVeto} from '../src/domain/series';
import {resolveRound} from '../src/domain/engine';
import {defaultDecision} from '../src/domain/tactics';
import {makeSave,validateSave} from '../src/domain/save';

const s=createSeries(newWorld(),'team-3','team-7',3,20261005);
s.engineVersion='causal-plans-v5';
delete s.winProbabilityVersion;
autoVeto(s);
for(let i=0;i<4;i++)resolveRound(s,{0:{...defaultDecision('T'),strategy:'balanced'}});

process.stdout.write(JSON.stringify(validateSave(makeSave(null,s,null))));
