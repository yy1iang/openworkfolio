<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/openworkfolio-dark.svg">
    <img src=".github/openworkfolio.svg" alt="OpenWorkfolio" width="360">
  </picture>
</h1>

<p align="center">
  <a href="https://yy1iang.github.io/openworkfolio/"><strong>Try OpenWorkfolio Lite in your browser</strong></a>
</p>

Edit the sample résumé or start with a blank one. No account is required. After accepting the terms, choose **Private mode** to work in memory or **Browser cache** to resume and autosave a CV in this browser. Lite does not store your CV in the cloud. If you use AI, only the text and optional job description you confirm are sent for processing.

## Run it on your computer

Install [Git](https://git-scm.com/downloads) and [Node.js 22 or newer](https://nodejs.org/). Open a terminal and run

```sh
git clone https://github.com/yy1iang/openworkfolio.git
cd openworkfolio
npm start
```

Open [http://127.0.0.1:8145](http://127.0.0.1:8145). The server listens only on your computer. No package installation or API key is needed for editing and exporting.

Keep the terminal open while you work. Press **Ctrl+C** to stop the server. Next time, run `npm start` from the `openworkfolio` folder.

## Use your own AI for Polish and Tailor

Stop the server, then run

```sh
npm run setup
```

1. Choose **OpenAI**, **OpenRouter**, **DeepSeek**, **Gemini**, **Anthropic**, **Ollama**, or **Custom**.
2. Enter the model ID from your provider. For example, OpenRouter uses IDs such as `google/gemma-4-26b-a4b-it:free`.
3. Paste your API key when prompted. The terminal hides it as you type. Skip this step for Ollama.

Run `npm start` again and refresh the editor. Try **AI Polish** on the sample résumé. Review the selected text and optional job description before sending. Your provider may charge for requests. If a request fails, check the terminal for a hint.

Choose **Custom** for an OpenAI-compatible Chat Completions API. Enter its base URL, such as `https://your-provider.example/v1`, or the full chat completions URL. Remote endpoints require HTTPS.

For a local model, start [Ollama](https://ollama.com/), choose **Ollama**, and enter an installed model name from `ollama list`. No key is needed. For another local server, choose **Custom** and use its loopback URL.

Run `npm run setup` again to change models or choose **0** to turn AI off. Settings are saved in `ai.local.json` outside the website folder. This file contains your key in plain text and Git ignores it. Keep it private.

<details>
<summary>Configure with environment variables instead</summary>

Set `OWF_PROVIDER` to a provider name above and set `OWF_MODEL` and `OWF_API_KEY` before starting the server. For **Custom**, also set `OWF_BASE_URL`. For **Ollama**, omit the key. Setting any of these variables replaces the entire saved configuration for that run. Use `PORT` to change the listening port.

</details>
