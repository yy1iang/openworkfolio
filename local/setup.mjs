import {rename, writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {createProvider, endpointFor, presets, settingsFile} from './ai.mjs';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('Run npm run setup in an interactive terminal.');
  process.exit(1);
}

// Keep the key out of the command line, terminal output and shell history.
let hidden = false;
const output = new Writable({
  write(chunk, encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  }
});
const terminal = createInterface({input:process.stdin, output, terminal:true, historySize:0});
const ask = async prompt => (await terminal.question(prompt)).trim();
terminal.on('SIGINT', () => { terminal.close(); process.stdout.write('\n'); process.exit(130); });

async function configure() {
  const names = Object.keys(presets);
  console.log('OpenWorkfolio · AI Polish and Tailor\n');
  names.forEach((name,i)=>console.log('  '+(i+1)+'. '+name+(name==='Custom'?' (OpenAI-compatible)':'')));
  console.log('  0. Turn AI off\n');
  const choice = await ask('Provider number > ');
  if (choice === '0') return {provider:'Off'};
  const provider = names[Number(choice)-1];
  if (!provider) throw Error('Choose a provider number from the list.');
  const settings = {provider};
  if (provider === 'Custom') settings.baseURL = await ask('API base URL, e.g. https://provider.example/v1 > ');
  const endpoint = endpointFor(provider, settings.baseURL);
  console.log('Requests will go to '+endpoint.host+'.');
  if (provider === 'Ollama') console.log('Use a model from ollama list.');
  if (provider === 'OpenRouter') console.log('Example model ID  google/gemma-4-26b-a4b-it:free');
  settings.model = await ask('Model ID from your provider > ');
  if (!settings.model) throw Error('A model ID is required.');
  if (provider !== 'Ollama') {
    process.stdout.write('API key (hidden'+(provider==='Custom'?', Enter for no key':'')+') > ');
    hidden = true;
    try { settings.apiKey = await ask(''); }
    finally { hidden = false; process.stdout.write('\n'); }
  }
  createProvider(settings);
  return settings;
}

try {
  const settings = await configure();
  const temp = new URL('ai.local.json.'+process.pid+'.tmp',settingsFile);
  await writeFile(temp, JSON.stringify(settings,null,2)+'\n', {mode:0o600, flag:'wx'});
  await rename(temp, settingsFile);
  console.log('Saved ai.local.json. Run npm start and refresh the editor.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  terminal.close();
}
