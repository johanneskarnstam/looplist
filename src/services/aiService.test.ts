import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetch = vi.fn();

const groqResponse = (content: string, status = 200, errorMessage?: string) =>
    new Response(
        JSON.stringify(status >= 200 && status < 300
            ? { choices: [{ message: { content } }] }
            : { error: { message: errorMessage || 'Groq API error' } }),
        { status, headers: { 'Content-Type': 'application/json' } }
    );

describe('aiService - generateListContent', () => {
    beforeEach(() => {
        vi.resetModules();
        mockFetch.mockReset();
        vi.stubGlobal('fetch', mockFetch);
        vi.stubEnv('VITE_GROQ_API_KEY', '');
        vi.stubEnv('VITE_GROQ_MODEL', '');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it('requires a Groq API key', async () => {
        const { generateListContent } = await import('./aiService');

        await expect(generateListContent('a prompt')).rejects.toThrow(/VITE_GROQ_API_KEY/);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('sends a chat completion request and returns the generated list', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockResolvedValueOnce(groqResponse(JSON.stringify({
            title: 'Shopping',
            items: ['Milk', 'Eggs'],
            categories: [],
            todos: [],
        })));

        const { generateListContent } = await import('./aiService');
        const result = await generateListContent('a shopping list');

        expect(result).toEqual({ title: 'Shopping', items: ['Milk', 'Eggs'] });
        expect(mockFetch).toHaveBeenCalledWith(
            'https://api.groq.com/openai/v1/chat/completions',
            expect.objectContaining({
                method: 'POST',
                headers: {
                    Authorization: 'Bearer test-groq-key',
                    'Content-Type': 'application/json',
                },
            })
        );

        const request = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(request.model).toBe('openai/gpt-oss-20b');
        expect(request.messages[0].content).toContain('oavsett vilket språk användarens prompt är skriven på');
        expect(request.messages).toEqual([
            expect.objectContaining({ role: 'system' }),
            { role: 'user', content: 'a shopping list' },
        ]);
        expect(request.response_format.json_schema.strict).toBe(true);
    });

    it('sends existing list items as reference when generating additions', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockResolvedValueOnce(groqResponse(JSON.stringify({
            title: 'Weekend trip',
            items: ['Rain jacket'],
            categories: [],
            todos: [],
        })));

        const { generateListContent } = await import('./aiService');
        await generateListContent('What am I missing for a weekend trip?', undefined, ['Passport', 'Socks']);

        const request = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(request.messages[0].content).toContain('Föreslå endast punkter som saknas');
        expect(request.messages[1].content).toContain('What am I missing for a weekend trip?');
        expect(request.messages[1].content).toContain('- Passport\n- Socks');
    });

    it('normalizes suggested categories and todos', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockResolvedValueOnce(groqResponse(JSON.stringify({
            title: 'Weekend trip',
            items: ['Socks'],
            categories: [{ name: 'Clothing', items: ['Socks'] }],
            todos: [' Water the plants ', '  '],
        })));

        const { generateListContent } = await import('./aiService');
        const result = await generateListContent('Pack for a weekend trip');

        expect(result.categories).toEqual([{ name: 'Clothing', items: ['Socks'] }]);
        expect(result.todos).toEqual(['Water the plants']);
    });

    it('uses the configured Groq model', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        vi.stubEnv('VITE_GROQ_MODEL', 'openai/gpt-oss-120b');
        mockFetch.mockResolvedValueOnce(groqResponse(JSON.stringify({
            title: 'Shopping',
            items: ['Milk'],
            categories: [],
            todos: [],
        })));

        const { generateListContent } = await import('./aiService');
        await generateListContent('a shopping list');

        expect(JSON.parse(mockFetch.mock.calls[0][1].body).model).toBe('openai/gpt-oss-120b');
    });

    it('rejects an invalid generated list', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockResolvedValueOnce(groqResponse(JSON.stringify({ title: 'Oops' })));

        const { generateListContent } = await import('./aiService');
        await expect(generateListContent('test')).rejects.toThrow(/ogiltigt listformat/i);
    });

    it('rejects non-JSON model output', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockResolvedValueOnce(groqResponse('not JSON'));

        const { generateListContent } = await import('./aiService');
        await expect(generateListContent('test')).rejects.toThrow(/giltig JSON/);
    });

    it.each([
        [401, /API-nyckeln/],
        [403, /åtkomst/i],
        [404, /modellen/i],
        [429, /användningsgräns/],
        [503, /tillfälligt otillgängligt/],
    ])('maps Groq HTTP %i errors to a useful message', async (status, expectedMessage) => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockResolvedValueOnce(groqResponse('', status));

        const { generateListContent } = await import('./aiService');
        await expect(generateListContent('test')).rejects.toThrow(expectedMessage);
    });

    it('reports network errors clearly', async () => {
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));

        const { generateListContent } = await import('./aiService');
        await expect(generateListContent('test')).rejects.toThrow(/Nätverksfel.*Groq/);
    });
});

describe('aiService - generatePromptDraft', () => {
    beforeEach(() => {
        vi.resetModules();
        mockFetch.mockReset();
        vi.stubGlobal('fetch', mockFetch);
        vi.stubEnv('VITE_GROQ_API_KEY', 'test-groq-key');
        vi.stubEnv('VITE_GROQ_MODEL', '');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it('requests a concise Swedish prompt draft using the list and category names', async () => {
        mockFetch.mockResolvedValueOnce(groqResponse('  Komplettera gymväskan med relevanta saker för träning.  '));

        const { generatePromptDraft } = await import('./aiService');
        const draft = await generatePromptDraft('Gymväska', 'Träning', 'openai/gpt-oss-20b');

        expect(draft).toBe('Komplettera gymväskan med relevanta saker för träning.');
        const request = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(request.model).toBe('openai/gpt-oss-20b');
        expect(request.messages[0].content).toContain('naturlig svenska');
        expect(request.messages[1].content).toBe(JSON.stringify({
            listName: 'Gymväska',
            categoryName: 'Träning',
        }));
        expect(request.max_completion_tokens).toBe(256);
        expect(request.response_format).toBeUndefined();
    });

    it('allows a missing category and rejects an empty draft', async () => {
        mockFetch.mockResolvedValueOnce(groqResponse('  '));

        const { generatePromptDraft } = await import('./aiService');
        await expect(generatePromptDraft('Gymväska')).rejects.toThrow(/tomt promptförslag/i);

        const request = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(request.messages[1].content).toBe(JSON.stringify({
            listName: 'Gymväska',
            categoryName: null,
        }));
    });

    it('surfaces Groq request errors for the caller to handle', async () => {
        mockFetch.mockResolvedValueOnce(groqResponse('', 429));

        const { generatePromptDraft } = await import('./aiService');
        await expect(generatePromptDraft('Gymväska', 'Träning')).rejects.toThrow(/användningsgräns/);
    });
});
