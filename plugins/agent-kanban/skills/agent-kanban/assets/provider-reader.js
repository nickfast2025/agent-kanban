// Accept one parsed usage export. Only model labels and native counters leave this function.
function extractUsage(obj) {
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const has = (x, k) => object(x) && Object.prototype.hasOwnProperty.call(x, k);
  const get = (x, k) => has(x, k) ? x[k] : undefined;
  function count(value, required = false) {
    if (value == null && !required) return null;
    if (!Number.isSafeInteger(value) || value < 0 || value > 10000000000000) {
      throw new Error(tr('用量缺失或无效。输入和输出必填，各项须为非负整数。','Missing or invalid usage. Include input and output counts. All counts must be non-negative integers.'));
    }
    return value;
  }
  function label(source, name) {
    if (name == null) return null;
    // Check the bare label, but keep Claude's reported context suffix in the result.
    const base = source === 'claude' && typeof name === 'string' ? name.replace(/\[1[mM]\]$/, '') : name;
    if (typeof name !== 'string' || name.length > 110 || !/^[A-Za-z0-9_.:/@+-]+$/.test(base)
        || /^(?:sk-|gh[pousr]_|github_pat_|AIza|AKIA|Bearer[.:]|eyJ|__proto__$|constructor$|prototype$)/i.test(base)
        || /:\/\/|@[^/]+\.[a-z]{2,}$|(?:^|[._:-])(?:api[_-]?key|password|secret|credential|access[_-]?token)(?:[._:-]|$)/i.test(base)) {
      throw new Error(tr('模型标识格式异常。请仅保留模型名称和用量数字。','Invalid model identifier. Include only model names and usage counts.'));
    }
    return name;
  }
  function row(source, model, inputs, output, cached, write, thoughts, total) {
    return {
      model: label(source, model), inputs: count(inputs, true), output: count(output, true),
      cached: count(cached), write: count(write), thoughts: count(thoughts), total: count(total)
    };
  }
  function byModel(source, models, convert) {
    if (!object(models)) throw new Error(tr('模型用量列表格式不正确。','Invalid model usage list.'));
    const names = Object.keys(models);
    if (names.length < 1 || names.length > 24) throw new Error(tr('每个文件需要 1 至 24 组模型用量。','Include usage for 1 to 24 models per file.'));
    return {source, rows: names.map(name => convert(name, models[name]))};
  }

  // Claude Code can include both model-level rows and their aggregate.
  const claude = get(obj, 'modelUsage');
  if (claude != null && (!object(claude) || Object.keys(claude).length)) {
    return byModel('claude', claude, (name, usage) => row('claude',
      name, get(usage, 'inputTokens'), get(usage, 'outputTokens'),
      get(usage, 'cacheReadInputTokens'), get(usage, 'cacheCreationInputTokens'),
      null, get(usage, 'totalTokens')));
  }
  const models = get(get(obj, 'stats'), 'models');
  if (models != null && (!object(models) || Object.keys(models).length)) {
    return byModel('gemini', models, (name, entry) => {
      const tokens = get(entry, 'tokens');
      return row('gemini', name, get(tokens, 'input'), get(tokens, 'candidates'),
        get(tokens, 'cached'), null, get(tokens, 'thoughts'), get(tokens, 'total'));
    });
  }
  const model = get(obj, 'model');
  const meta = get(obj, 'usageMetadata');
  if (object(meta)) {
    return {source: 'gemini', rows: [row('gemini',
      get(obj, 'modelVersion') ?? model, get(meta, 'promptTokenCount'), get(meta, 'candidatesTokenCount'),
      get(meta, 'cachedContentTokenCount'), null, get(meta, 'thoughtsTokenCount'), get(meta, 'totalTokenCount'))]};
  }
  const usage = get(obj, 'usage');
  const snake = has(usage, 'input_tokens') || has(usage, 'output_tokens');
  const camel = has(usage, 'inputTokens') || has(usage, 'outputTokens');
  if (snake && !camel) {
    return {source: 'claude', rows: [row('claude',
      model, get(usage, 'input_tokens'), get(usage, 'output_tokens'),
      get(usage, 'cache_read_input_tokens'), get(usage, 'cache_creation_input_tokens'),
      null, get(usage, 'total_tokens'))]};
  }
  if (camel && !snake) {
    return {source: 'cursor', rows: [row('cursor',
      model, get(usage, 'inputTokens'), get(usage, 'outputTokens'),
      get(usage, 'cacheReadTokens'), get(usage, 'cacheWriteTokens'), get(usage, 'reasoningTokens'), get(usage, 'totalTokens'))]};
  }
  throw new Error(tr('无法识别用量格式。请选择 Claude Code、Gemini 或 Cursor 的单份 JSON 用量记录。','Unknown format. Choose a single JSON usage export from Claude Code, Gemini or Cursor.'));
}
