const { readFileSync } = require('node:fs');

const levels = ['error', 'warning', 'info'];
const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false
});
const schema = object({
  summary: { type: 'string' },
  comments: {
    type: 'array',
    items: object({
      file: { type: 'string' },
      line: { type: 'integer' },
      severity: { type: 'string', enum: levels },
      message: { type: 'string' },
      suggestion: { type: ['string', 'null'] }
    })
  }
});

function numberDiff(lines) {
  const valid = new Map();
  let file, next;
  const numbered = lines.map(row => {
    if (row.startsWith('diff --git ')) {
      file = next = undefined;
    } else if (next === undefined && row.startsWith('+++ b/')) {
      file = row.slice(6).split('\t')[0];
      valid.set(file, new Set());
    } else if (row.startsWith('@@ ')) {
      const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
      next = match ? Number(match[1]) : undefined;
    } else if (file && next !== undefined && /^[+ ]/.test(row)) {
      valid.get(file).add(next);
      return next++ + ' ' + row;
    }
    return row;
  });
  return { content: numbered.join('\n'), valid };
}

const result = summary => ({ summary, comments: [] });
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function validate(data, valid) {
  if (!nonempty(data?.summary) || !Array.isArray(data.comments)) {
    return result('Некорректная структура ответа Groq.');
  }
  const review = result(data.summary);
  for (const c of data.comments.slice(0, 10)) {
    if (!nonempty(c?.message)) {
      review.summary += '\n\nGroq вернул замечание без текста.';
    } else if (!valid.get(c.file)?.has(c.line) || !levels.includes(c.severity) ||
               !(c.suggestion === null || typeof c.suggestion === 'string')) {
      const location = nonempty(c.file) && Number.isInteger(c.line)
        ? c.file + ':' + c.line + ' — ' : '';
      review.summary += '\n\n- ' + location + c.message;
    } else {
      review.comments.push(c);
    }
  }
  return review;
}

async function review() {
  const diff = readFileSync(process.argv[2], 'utf8');
  const lines = diff.replace(/\n$/, '').split('\n');
  if (!diff.trim()) return result('Нет текстовых изменений для проверки.');
  if (lines.length > 400 || diff.length > 40000) {
    return result('Проверка пропущена. Размер diff превышает лимит (' +
      lines.length + '/400 строк, ' + diff.length + '/40000 символов).');
  }
  const key = process.env.GROQ_API_KEY;
  if (!key?.trim()) return result('Проверка пропущена. Не задан GROQ_API_KEY.');

  const instructions = readFileSync('.github/review-instructions.md', 'utf8');
  const { content, valid } = numberDiff(lines);
  const signal = AbortSignal.timeout(60000);
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content }
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'review', strict: true, schema }
        }
      })
    });
    if (!response.ok) return result('Ошибка Groq API. HTTP ' + response.status);
    const payload = await response.json();
    const answer = payload?.choices?.[0]?.message?.content;
    if (!nonempty(answer)) return result('Некорректная структура ответа Groq.');
    return validate(JSON.parse(answer), valid);
  } catch (error) {
    if (signal.aborted || ['AbortError', 'TimeoutError'].includes(error.name)) {
      return result('Groq не ответил за 60 секунд.');
    }
    if (error instanceof SyntaxError) return result('Groq вернул невалидный JSON.');
    return result('Не удалось получить ответ от Groq.');
  }
}

review()
  .catch(() => result('Не удалось подготовить данные для проверки.'))
  .then(output => console.log(JSON.stringify(output)));
