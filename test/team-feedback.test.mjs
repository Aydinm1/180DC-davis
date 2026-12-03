import test from 'node:test';
import assert from 'node:assert/strict';
import { teamFeedbackError, teamFeedbackStarter } from '../src/lib/teams/feedback.ts';
import { briefInline } from '../src/lib/program/brief.ts';
test('team feedback accepts bounded notes and explicit clears, with valid optimistic versions',()=>{
 for(const text of ['', '## What worked well\n\n- Clear visual story.', '😀'.repeat(50000)])assert.equal(teamFeedbackError(text,0),undefined);
 for(const text of [null,42,{},'x\0y','😀'.repeat(50001)])assert.ok(teamFeedbackError(text,0));
 for(const version of [-1,0.5,NaN,'1',Number.MAX_SAFE_INTEGER+1])assert.ok(teamFeedbackError('Notes',version));
 assert.match(teamFeedbackStarter,/What worked well/);assert.match(teamFeedbackStarter,/Areas to strengthen/);assert.match(teamFeedbackStarter,/Suggestions and next steps/);
});
test('feedback formatting keeps unsafe links inert',()=>{
 assert.ok(!briefInline('[unsafe](javascript:alert(1))').some(part=>part.type==='link'));
 assert.ok(briefInline('[reference](https://example.com)').some(part=>part.type==='link'));
});
