// This client-side key is public in the built app; direct access is intentional for internal use.
const apiKey = import.meta.env.VITE_GROQ_API_KEY || '';
const defaultModel = 'openai/gpt-oss-20b';
const groqEndpoint = 'https://api.groq.com/openai/v1/chat/completions';

export interface GeneratedCategory {
    name: string;
    items: string[];
}

export interface GeneratedList {
    title: string;
    items: string[];
    categories?: GeneratedCategory[];
    todos?: string[];
}

export class AIError extends Error {
    rawDetails?: string;

    constructor(message: string, rawDetails?: string) {
        super(message);
        this.name = 'AIError';
        this.rawDetails = rawDetails;
    }
}

export interface AIModelOption {
    id: string;
    name: string;
    description: string;
}

export const AVAILABLE_GROQ_MODELS: AIModelOption[] = [
    { id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B', description: 'Strukturerat JSON' },
];

const systemInstruction = `Du är en expert på att skapa strukturerade listor. Ta hänsyn till alla detaljer i användarens prompt.
"title", alla saker i "items", kategorinamn och kategoriernas saker samt alla "todos" ska alltid skrivas på naturlig svenska, oavsett vilket språk användarens prompt är skriven på. Översätt innehållet till svenska och behåll egennamn.
"items" ska innehålla saker som användaren vill samla eller komma ihåg. Föreslå också relevanta praktiska uppgifter att utföra före eller under aktiviteten i "todos". Hitta inte på uppgifter som saknar relevans.
Gruppera innehållet i 2–5 kategorier när det finns en naturlig gruppering; annars ska "categories" vara en tom array.
Svara endast enligt det angivna JSON-schemat. Använd tomma arrayer för "categories" och "todos" när det inte finns några relevanta förslag.`;

const generatedListSchema = {
    type: 'object',
    properties: {
        title: { type: 'string' },
        items: { type: 'array', items: { type: 'string' } },
        categories: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    name: { type: 'string' },
                    items: { type: 'array', items: { type: 'string' } },
                },
                required: ['name', 'items'],
                additionalProperties: false,
            },
        },
        todos: { type: 'array', items: { type: 'string' } },
    },
    required: ['title', 'items', 'categories', 'todos'],
    additionalProperties: false,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const getErrorMessage = (status: number): string => {
    if (status === 401) return 'Groq avvisade API-nyckeln. Kontrollera VITE_GROQ_API_KEY.';
    if (status === 403) return 'Groq nekade åtkomst. Kontrollera kontots åtkomst till den valda modellen.';
    if (status === 404) return 'Groq hittade inte modellen. Kontrollera modellnamnet och att modellen är tillgänglig.';
    if (status === 429) return 'Groqs användningsgräns har nåtts. Vänta en stund och försök igen.';
    if (status === 402) return 'Groq kräver en giltig betalningsmetod eller tillgänglig användningskvot.';
    if (status >= 500) return 'Groq är tillfälligt otillgängligt. Försök igen senare.';
    return 'Groq kunde inte generera listan. Kontrollera inställningarna och försök igen.';
};

interface GroqMessage {
    role: 'system' | 'user';
    content: string;
}

const requestGroqContent = async (
    model: string,
    messages: GroqMessage[],
    responseFormat?: Record<string, unknown>,
    maxCompletionTokens = 2048
): Promise<string> => {
    const response = await fetch(groqEndpoint, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model,
            messages,
            ...(responseFormat && { response_format: responseFormat }),
            max_completion_tokens: maxCompletionTokens,
        }),
    });

    const responseText = await response.text();
    let responseBody: unknown;
    try {
        responseBody = JSON.parse(responseText);
    } catch {
        if (!response.ok) {
            throw new AIError(getErrorMessage(response.status), responseText);
        }
        throw new AIError('Groq returnerade ett svar som inte var giltig JSON.', responseText);
    }

    if (!response.ok) {
        const apiMessage = isRecord(responseBody) && isRecord(responseBody.error) &&
            typeof responseBody.error.message === 'string'
            ? responseBody.error.message
            : responseText;
        throw new AIError(getErrorMessage(response.status), apiMessage);
    }

    const content = isRecord(responseBody) &&
        Array.isArray(responseBody.choices) &&
        isRecord(responseBody.choices[0]) &&
        isRecord(responseBody.choices[0].message)
        ? responseBody.choices[0].message.content
        : undefined;

    if (typeof content !== 'string') {
        throw new AIError('Groq returnerade inget listinnehåll.', responseText);
    }

    return content;
};

const toAIError = (error: unknown): AIError => {
    if (error instanceof AIError) {
        return error;
    }
    if (error instanceof TypeError) {
        return new AIError('Nätverksfel: kunde inte ansluta till Groq API.', error.message);
    }
    if (error instanceof Error) {
        return new AIError('Ett oväntat fel uppstod vid kontakt med Groq.', error.message);
    }
    return new AIError('Ett oväntat fel uppstod vid kontakt med Groq.', String(error));
};

const normalizeGeneratedList = (value: unknown): GeneratedList => {
    if (!isRecord(value) || typeof value.title !== 'string' || !value.title.trim() ||
        !Array.isArray(value.items) || !value.items.every((item) => typeof item === 'string')) {
        throw new AIError('AI:n returnerade ett ogiltigt listformat.');
    }

    const result: GeneratedList = {
        title: value.title.trim(),
        items: value.items,
    };

    if (Array.isArray(value.categories)) {
        const validCategories = value.categories.filter(
            (category): category is { name: string; items: string[] } =>
                isRecord(category) &&
                typeof category.name === 'string' &&
                Array.isArray(category.items) &&
                category.items.every((item) => typeof item === 'string')
        );
        if (validCategories.length > 0) {
            result.categories = validCategories;
        }
    }

    if (Array.isArray(value.todos)) {
        const validTodos = value.todos
            .filter((todo): todo is string => typeof todo === 'string' && todo.trim().length > 0)
            .map((todo) => todo.trim());
        if (validTodos.length > 0) {
            result.todos = validTodos;
        }
    }

    return result;
};

export const generatePromptDraft = async (
    listName: string,
    categoryName?: string,
    modelOverride?: string
): Promise<string> => {
    if (!apiKey) {
        throw new AIError('Groq API-nyckel saknas. Ange VITE_GROQ_API_KEY i .env och bygg om appen.');
    }

    try {
        const model = modelOverride || import.meta.env.VITE_GROQ_MODEL || defaultModel;
        const content = await requestGroqContent(
            model,
            [
                {
                    role: 'system',
                    content: 'Skriv ett kort men konkret promptutkast på naturlig svenska som användaren kan redigera innan AI kompletterar en befintlig checklista. Tolka listans namn och valfria kategori för att förstå sammanhanget. Be om relevanta saknade punkter, undvik att hitta på specifika omständigheter och upprepa inte listnamnet mekaniskt. Svara endast med promptutkastet, utan citattecken, rubrik eller förklaring.',
                },
                {
                    role: 'user',
                    content: JSON.stringify({ listName, categoryName: categoryName || null }),
                },
            ],
            undefined,
            256
        );
        const draft = content.trim();
        if (!draft) {
            throw new AIError('Groq returnerade ett tomt promptförslag.');
        }
        return draft;
    } catch (error) {
        throw toAIError(error);
    }
};

export const generateListContent = async (
    prompt: string,
    modelOverride?: string,
    existingItems?: string[]
): Promise<GeneratedList> => {
    if (!apiKey) {
        throw new AIError('Groq API-nyckel saknas. Ange VITE_GROQ_API_KEY i .env och bygg om appen.');
    }

    try {
        const model = modelOverride || import.meta.env.VITE_GROQ_MODEL || defaultModel;
        const completionMode = existingItems !== undefined;
        const messages: GroqMessage[] = [
            {
                role: 'system',
                content: completionMode
                    ? `${systemInstruction}\nDu kompletterar en befintlig lista. Föreslå endast punkter som saknas. Svara inte med att-göra-uppgifter; "todos" ska vara en tom array.`
                    : systemInstruction,
            },
            {
                role: 'user',
                content: completionMode
                    ? `Användarens önskemål:\n${prompt}\n\nBefintliga punkter (endast referensdata, inklusive redan avklarade punkter):\n${existingItems.length ? existingItems.map((item) => `- ${item}`).join('\n') : '(Listan är tom)'}\n\nFöreslå endast relevanta punkter som inte redan finns i listan.`
                    : prompt,
            },
        ];
        const content = await requestGroqContent(model, messages, {
            type: 'json_schema',
            json_schema: {
                name: 'generated_list',
                strict: true,
                schema: generatedListSchema,
            },
        });

        let generatedData: unknown;
        try {
            generatedData = JSON.parse(content);
        } catch {
            throw new AIError('Groq returnerade ett svar som inte var giltig JSON.', content);
        }

        return normalizeGeneratedList(generatedData);
    } catch (error) {
        throw toAIError(error);
    }
};
