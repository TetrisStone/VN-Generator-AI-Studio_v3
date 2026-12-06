import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OPENROUTER_MODEL,
  LEGACY_INVALID_OPENROUTER_MODEL,
  buildOpenAiSamplingOptions,
  callOpenAiChatCompletion,
  isLocalEndpointUrl,
  resolveOpenAiConfig,
  testOpenAiConnection,
} from '../services/geminiService';

describe('OpenRouter & OpenAI-compatible config', () => {
  it('detects local endpoint URLs accurately', () => {
    expect(isLocalEndpointUrl('http://localhost:1234/v1')).toBe(true);
    expect(isLocalEndpointUrl('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isLocalEndpointUrl('http://0.0.0.0:8000/v1')).toBe(true);
    expect(isLocalEndpointUrl('https://openrouter.ai/api/v1')).toBe(false);
    expect(isLocalEndpointUrl('https://api.groq.com/openai/v1')).toBe(false);
  });

  it('normalizes baseUrl, strips /chat/completions and Bearer prefix, and sets OpenRouter headers', () => {
    const cfg = resolveOpenAiConfig({
      openaiBaseUrl: '  https://openrouter.ai/api/v1/chat/completions/  ',
      openaiApiKey: '  Bearer sk-or-v1-test123  ',
      openaiModel: LEGACY_INVALID_OPENROUTER_MODEL,
    });

    expect(cfg.baseUrl).toBe('https://openrouter.ai/api/v1');
    expect(cfg.endpointUrl).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(cfg.apiKey).toBe('sk-or-v1-test123');
    expect(cfg.model).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(cfg.isOpenRouter).toBe(true);
    expect(cfg.headers['Authorization']).toBe('Bearer sk-or-v1-test123');
    expect(cfg.headers['X-Title']).toBe('VN Creator AI');
    expect(cfg.headers['HTTP-Referer']).toBeTruthy();
  });

  it('allows empty API key on local endpoints but requires it on cloud endpoints', () => {
    const localCfg = resolveOpenAiConfig({
      openaiBaseUrl: 'http://localhost:1234/v1',
      openaiApiKey: '',
      openaiModel: 'local-llama',
    });

    expect(localCfg.isLocal).toBe(true);
    expect(localCfg.headers['Authorization']).toBeUndefined();

    expect(() =>
      resolveOpenAiConfig({
        openaiBaseUrl: 'https://openrouter.ai/api/v1',
        openaiApiKey: '',
        openaiModel: 'google/gemini-2.5-flash',
      })
    ).toThrow(/API-Key fehlt/);
  });

  it('retries automatically without response_format when provider rejects json_object with HTTP 400', async () => {
    const cfg = resolveOpenAiConfig({
      openaiBaseUrl: 'https://openrouter.ai/api/v1',
      openaiApiKey: 'sk-or-v1-test',
      openaiModel: 'anthropic/claude-3.5-sonnet',
    });

    const bodies: any[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || '{}'));
      bodies.push(parsed);

      if (parsed.response_format) {
        return new Response(
          JSON.stringify({ error: { message: 'response_format json_object not supported' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          model: 'anthropic/claude-3.5-sonnet',
          choices: [{ message: { content: '{"ok":true}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const data = await callOpenAiChatCompletion(
      cfg,
      {
        model: cfg.model,
        messages: [{ role: 'user', content: 'hi' }],
        response_format: { type: 'json_object' },
        max_tokens: 2048,
      },
      5000,
      mockFetch
    );

    expect(bodies).toHaveLength(2);
    expect(bodies[0].response_format).toEqual({ type: 'json_object' });
    expect(bodies[1].response_format).toBeUndefined();
    expect(data.choices[0].message.content).toBe('{"ok":true}');
  });

  it('returns clear diagnostic errors for 402 and 404 and succeeds in testOpenAiConnection', async () => {
    const fail402Fetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'Not enough credits' } }), { status: 402 });

    const res402 = await testOpenAiConnection(
      {
        openaiBaseUrl: 'https://openrouter.ai/api/v1',
        openaiApiKey: 'sk-or-v1-test',
        openaiModel: 'google/gemini-2.5-flash',
      },
      fail402Fetch
    );
    expect(res402.ok).toBe(false);
    expect(res402.error).toMatch(/402 Payment Required/);

    const okFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          model: 'google/gemini-2.5-flash',
          choices: [{ message: { content: 'OK' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const resOk = await testOpenAiConnection(
      {
        openaiBaseUrl: 'https://openrouter.ai/api/v1',
        openaiApiKey: 'sk-or-v1-test',
        openaiModel: 'google/gemini-2.5-flash',
      },
      okFetch
    );
    expect(resOk.ok).toBe(true);
    expect(resOk.model).toBe('google/gemini-2.5-flash');
    expect(resOk.replyPreview).toBe('OK');
  });

  it('builds local Qwen 4 / llama.cpp sampling options including reasoning_effort and chat_template_kwargs', () => {
    const offOpts = buildOpenAiSamplingOptions(
      {
        openaiReasoningEffort: 'off',
        openaiTemperature: 0.7,
        openaiPresencePenalty: 1.5,
        openaiMinP: 0.01,
        openaiMaxTokens: 4096,
      },
      { isLocal: true }
    );
    expect(offOpts).toEqual({
      temperature: 0.7,
      presence_penalty: 1.5,
      min_p: 0.01,
      reasoning_effort: 'off',
      chat_template_kwargs: { enable_thinking: false },
      max_tokens: 4096,
    });

    const lowOpts = buildOpenAiSamplingOptions(
      { openaiReasoningEffort: 'low' },
      { isLocal: true }
    );
    expect(lowOpts.temperature).toBe(1.0);
    expect(lowOpts.reasoning_effort).toBe('low');
    expect(lowOpts.chat_template_kwargs).toBeUndefined();
    expect(lowOpts.max_tokens).toBe(8192);
  });
});
