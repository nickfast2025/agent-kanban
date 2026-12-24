'use strict';
const localized = require('./test-locales.cjs').localized;
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const source = fs.readFileSync(path.join(__dirname, '..', 'plugins', 'agent-kanban', 'skills',
  'agent-kanban', 'assets', 'provider-reader.js'), 'utf8');
const extractUsage = localized('"use strict";\n' + source + '\nreturn extractUsage;')();
const row = changes => ({model: null, inputs: 30, output: 8, cached: null, write: null,
  thoughts: null, total: null, ...changes});

test('Claude aggregate is projected without text, inferred totals or hidden input adjustments', () => {
  const sample = {model: 'claude-example', result: 'private', api_key: 'private',
    usage: {input_tokens: 30, output_tokens: 8, cache_read_input_tokens: 50,
      cache_creation_input_tokens: 0, internal: 'private'}};
  assert.deepEqual(extractUsage(sample), {
    source:'claude', rows:[row({model:'claude-example', cached:50, write:0})]
  });
  assert.deepEqual(extractUsage({modelUsage:{}, usage:{input_tokens:30, output_tokens:8}}),
    {source:'claude', rows:[row()]});
});

test('Claude per-model totals replace the aggregate and preserve the two cache types', () => {
  const sample = {usage:{input_tokens:4000, output_tokens:900}, modelUsage:{
    'a-v1:0':{inputTokens:30, outputTokens:8, cacheReadInputTokens:4, cacheCreationInputTokens:9},
    'b-2':{inputTokens:0, outputTokens:0}}};
  assert.deepEqual(extractUsage(sample), {source:'claude', rows:[
    row({model:'a-v1:0', cached:4, write:9}), row({model:'b-2', inputs:0, output:0})]});
});

test('Claude context suffix is preserved, bounded and never masks sensitive model labels', () => {
  const aggregate = model => ({model, usage:{input_tokens:30, output_tokens:8}});
  const perModel = model => ({modelUsage:{[model]:{inputTokens:30, outputTokens:8}}});
  for (const model of ['deepseek-flash[1m]', 'a'.repeat(106)+'[1M]']) {
    for (const sample of [aggregate(model),perModel(model)]) {
      assert.deepEqual(extractUsage(sample), {source:'claude', rows:[row({model})]});
    }
    assert.throws(() => extractUsage({model,usage:{inputTokens:30,outputTokens:8}}));
    assert.throws(() => extractUsage({model,usageMetadata:{promptTokenCount:30,candidatesTokenCount:8}}));
    assert.throws(() => extractUsage({stats:{models:{[model]:{tokens:{input:30,candidates:8}}}}}));
  }
  for (const model of ['a'.repeat(107)+'[1m]', 'demo[1m]x', 'demo[1m][1M]', '[1m]', 'demo[]',
    'demo[2m]', 'demo[1m]\n', 'sk-example', 'demo.secret[1M]', 'name@example.invalid[1m]',
    'constructor[1m]', 'https://invalid[1m]', 'api_key[1M]']) {
    for (const sample of [aggregate(model),perModel(model)]) assert.throws(() => extractUsage(sample));
  }
});

test('Gemini CLI preserves native thoughts and total columns independently', () => {
  const obj = {response:'private', stats:{models:{
    'gemini-1':{tokens:{input:30, candidates:8, cached:16, thoughts:9, total:47, tool:2}},
    'gemini-2':{tokens:{input:30, candidates:8}}}}};
  assert.deepEqual(extractUsage(obj), {source:'gemini', rows:[
    row({model:'gemini-1', cached:16, thoughts:9, total:47}), row({model:'gemini-2'})]});
});

test('Gemini native usageMetadata retains a reported zero', () => {
  const response = {modelVersion:'models/gemini-test', candidates:[{text:'private'}], usageMetadata:{
    promptTokenCount:30, candidatesTokenCount:8, cachedContentTokenCount:0,
    thoughtsTokenCount:11, totalTokenCount:49}};
  assert.deepEqual(extractUsage(response), {source:'gemini', rows:[
    row({model:'models/gemini-test', cached:0, thoughts:11, total:49})]});
});

test('Cursor CLI caches stay separate and unreported fields stay null', () => {
  const usage = {inputTokens:30, outputTokens:8, cacheReadTokens:14, cacheWriteTokens:2, prompt:'private'};
  assert.deepEqual(extractUsage({usage}), {source:'cursor', rows:[row({cached:14, write:2})]});
});

test('wrong shape, malformed data, non-integers, mixed schemas and partial exports are rejected', () => {
  const invalid = [null, [], {}, {usage:[]}, {usage:{input_tokens:1, outputTokens:8}},
    {usageMetadata:{promptTokenCount:0}}, {stats:{models:{a:{tokens:{input:1, candidates:-1}}}}},
    {usage:{input_tokens:1, output_tokens:1}, modelUsage:{a:{inputTokens:1, outputTokens:2}, b:null}},
    {modelUsage:Object.fromEntries(Array.from({length:25}, (_,i)=>['m'+i,{inputTokens:1,outputTokens:2}]))}];
  for (const value of ['1', true, false, -1, 2.4, NaN, Infinity, 10**13+1, {}, []]) {
    invalid.push({usage:{inputTokens:value, outputTokens:0}});
    invalid.push({usageMetadata:{promptTokenCount:3, candidatesTokenCount:0, thoughtsTokenCount:value}});
  }
  for (const input of invalid) assert.throws(() => extractUsage(input), /[\u4e00-\u9fff]/);
});

test('unexpected text or credential-shaped model labels never appear in output or errors', () => {
  for (const model of ['private text', 'sk-private-sample', 'private@example.invalid',
    'https://private.example', 'a'.repeat(111), '<private>', 'private\nline']) {
    assert.throws(() => extractUsage({model,usage:{input_tokens:1,output_tokens:2}}),
      error => error instanceof Error && !error.message.includes(model));
  }
});
