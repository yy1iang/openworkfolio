import {readFile} from 'node:fs/promises';

export const settingsFile = new URL('../ai.local.json', import.meta.url);
export const presets = {
  OpenAI: 'https://api.openai.com/v1',
  OpenRouter: 'https://openrouter.ai/api/v1',
  DeepSeek: 'https://api.deepseek.com',
  Gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  Anthropic: 'https://api.anthropic.com/v1',
  Ollama: 'http://127.0.0.1:11434/v1',
  Custom: ''
};

export function endpointFor(provider, baseURL) {
  if (!Object.hasOwn(presets, provider)) throw Error('Choose a listed AI provider.');
  const suffix = provider === 'Anthropic' ? '/messages' : '/chat/completions';
  let url;
  try {
    url = new URL(presets[provider] || baseURL);
  } catch {
    throw Error('Enter a valid API base URL, including https:// and the API version if needed.');
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw Error('Use HTTPS for remote providers. HTTP is allowed only on this machine.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw Error('Use a base URL without credentials, query parameters or fragments.');
  }
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith(suffix) ? path : path + suffix;
  return url;
}

// Provider responses can echo private input. Display only our own diagnostics.
export function requestError(status) {
  if (status === 401 || status === 403) return 'Check the API key and model access.';
  if (status === 402) return 'Check your provider balance.';
  if (status === 429) return 'Rate limit reached. Check your provider quota or retry later.';
  if ([400,404,422].includes(status)) return 'Check the model ID and API URL with npm run setup.';
  return 'Check the provider connection and retry.';
}

export function createProvider({provider, baseURL, model, apiKey = ''}, send = fetch) {
  const endpoint = endpointFor(provider, baseURL);
  if (typeof model !== 'string' || !model.trim() || /[\r\n]/.test(model)) throw Error('Enter a model ID.');
  if (typeof apiKey !== 'string' || /\s/.test(apiKey) ||
      (!apiKey && !['Ollama', 'Custom'].includes(provider))) throw Error('Check your API key.');
  const anthropic = provider === 'Anthropic';
  const headers = {'Content-Type':'application/json'};
  if (anthropic) {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (apiKey) {
    headers.Authorization = 'Bearer ' + apiKey;
  }
  return {
    name: provider === 'Custom' ? endpoint.host : provider,
    async generate(messages, signal) {
      // Leave sampling and reasoning options to the selected model.
      const body = anthropic
        ? {model, system:messages[0].content, messages:messages.slice(1), max_tokens:1200}
        : {model, messages};
      const response = await send(endpoint, {
        method:'POST', headers, body:JSON.stringify(body), redirect:'error',
        signal:AbortSignal.any([signal, AbortSignal.timeout(40000)])
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw Object.assign(Error('AI request failed'), {status:response.status});
      }
      const result = await response.json();
      if (anthropic) {
        if (result.stop_reason !== 'end_turn') return null;
        return result.content.filter(part=>part.type==='text').map(part=>part.text).join('\n');
      }
      const choice = result?.choices?.[0];
      if (choice?.finish_reason && choice.finish_reason !== 'stop') return null;
      return choice?.message?.refusal ? null : choice?.message?.content;
    }
  };
}

// Environment overrides are all-or-nothing so a saved key cannot follow a URL change.
export async function loadProvider(env = process.env, file = settingsFile) {
  if (['OWF_BASE_URL','OWF_MODEL','OWF_API_KEY','OWF_PROVIDER'].some(key=>Object.hasOwn(env,key))) {
    return createProvider({
      provider:env.OWF_PROVIDER || 'Custom', baseURL:env.OWF_BASE_URL,
      model:env.OWF_MODEL, apiKey:env.OWF_API_KEY
    });
  }
  let data;
  try {
    data = await readFile(file,'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw Error('Cannot read ai.local.json.');
  }
  let settings;
  try {
    settings = JSON.parse(data);
    if (!settings || typeof settings !== 'object') throw Error();
  } catch {
    throw Error('Invalid ai.local.json. Run npm run setup again.');
  }
  return settings.provider === 'Off' ? null : createProvider(settings);
}
