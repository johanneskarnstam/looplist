import React, { useState, useEffect, useRef } from 'react';
import { Check, X, Folder, Loader2, Wand2, AlertTriangle, Sparkles, Mic, MicOff, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Category, Item, List, Section } from '../types';
import { generateListContent, generatePromptDraft, GeneratedList, AVAILABLE_GROQ_MODELS } from '../services/aiService';
import { useVoiceInput } from '../hooks/useVoiceInput';

type CheckboxState = boolean | 'mixed';

interface RoundCheckboxProps {
    label: string;
    checked: CheckboxState;
    onChange: () => void;
    disabled?: boolean;
}

const RoundCheckbox: React.FC<RoundCheckboxProps> = ({ label, checked, onChange, disabled = false }) => (
    <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        onClick={onChange}
        aria-disabled={disabled}
        disabled={disabled}
        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed ${
            checked === true
                ? 'border-purple-600 bg-purple-600 text-white'
                : checked === 'mixed'
                    ? 'border-purple-600 bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-200'
                    : disabled
                        ? 'border-gray-200 text-transparent dark:border-gray-700'
                        : 'border-gray-300 text-transparent hover:border-purple-500 dark:border-gray-600'
        }`}
    >
        {checked === true ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : checked === 'mixed' ? <span aria-hidden="true">−</span> : null}
    </button>
);

const getItemSelectionKeys = (items: string[], occurrences = new Map<string, number>) =>
    items.map((item) => {
        const normalizedItem = item.trim().toLowerCase();
        const occurrence = occurrences.get(normalizedItem) ?? 0;
        occurrences.set(normalizedItem, occurrence + 1);
        return JSON.stringify([normalizedItem, occurrence]);
    });

const getCategoryItemSelectionKeys = (categories: GeneratedList['categories']) => {
    const occurrences = new Map<string, number>();
    return (categories ?? []).map((category) => getItemSelectionKeys(category.items, occurrences));
};

const getGeneratedItemSelectionKeys = (generatedList: GeneratedList) => {
    const categoryKeys = getCategoryItemSelectionKeys(generatedList.categories);
    return new Set([
        ...getItemSelectionKeys(generatedList.items),
        ...categoryKeys.flat(),
    ]);
};

const normalizeItemText = (text: string) =>
    text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('sv-SE');

const getDuplicateItemSelectionKeys = (items: string[], existingItems: Item[]) => {
    const seenItems = new Set(existingItems.map(({ text }) => normalizeItemText(text)));
    const duplicateKeys = new Set<string>();
    const itemKeys = getItemSelectionKeys(items);

    items.forEach((item, index) => {
        const normalizedItem = normalizeItemText(item);
        if (seenItems.has(normalizedItem)) {
            duplicateKeys.add(itemKeys[index]);
        } else {
            seenItems.add(normalizedItem);
        }
    });

    return duplicateKeys;
};

const getCategoryDuplicateItemSelectionKeys = (
    categories: GeneratedList['categories'],
    existingItems: Item[]
) => {
    const seenItems = new Set(existingItems.map(({ text }) => normalizeItemText(text)));
    const occurrences = new Map<string, number>();
    const duplicateKeys = new Set<string>();

    for (const category of categories ?? []) {
        const itemKeys = getItemSelectionKeys(category.items, occurrences);
        category.items.forEach((item, index) => {
            const normalizedItem = normalizeItemText(item);
            if (seenItems.has(normalizedItem)) {
                duplicateKeys.add(itemKeys[index]);
            } else {
                seenItems.add(normalizedItem);
            }
        });
    }

    return duplicateKeys;
};

interface AIListGeneratorModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave?: (name: string, items: Item[], categoryId: string, aiPrompt?: string, sections?: Section[], suggestedTodos?: string[]) => Promise<void>;
    categories?: Category[];
    onAddCategory?: (name: string) => Promise<string>;
    existingList?: List;
    categoryName?: string;
    onAddToExistingList?: (items: Item[], sections?: Section[]) => Promise<void>;
}

export const AIListGeneratorModal: React.FC<AIListGeneratorModalProps> = ({
    isOpen,
    onClose,
    onSave,
    categories = [],
    onAddCategory,
    existingList,
    categoryName,
    onAddToExistingList,
}) => {
    const { t } = useTranslation();
    const [prompt, setPrompt] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [generatedList, setGeneratedList] = useState<GeneratedList | null>(null);
    const [includedItemKeys, setIncludedItemKeys] = useState<Set<string>>(new Set());
    const [includedTodoIndexes, setIncludedTodoIndexes] = useState<Set<number>>(new Set());
    const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
    const [isSaving, setIsSaving] = useState(false);
    const [isCreatingCategory, setIsCreatingCategory] = useState(false);
    const [newCategoryName, setNewCategoryName] = useState('');
    const [errorDetails, setErrorDetails] = useState<string | null>(null);
    const [isErrorDetailsOpen, setIsErrorDetailsOpen] = useState(false);
    const [isPromptDraftLoading, setIsPromptDraftLoading] = useState(false);
    const [promptDraftError, setPromptDraftError] = useState('');
    const [viewMode, setViewMode] = useState<'flat' | 'categories'>('flat');
    const [selectedModel, setSelectedModel] = useState<string>(() => {
        const configuredModel = import.meta.env.VITE_GROQ_MODEL;
        const defaultModel = AVAILABLE_GROQ_MODELS[0].id;
        try {
            const storedModel = localStorage.getItem('looplist_groq_model');
            const preferredModel = storedModel || configuredModel;
            return AVAILABLE_GROQ_MODELS.find((model) => model.id === preferredModel)?.id || defaultModel;
        } catch {
            return AVAILABLE_GROQ_MODELS.find((model) => model.id === configuredModel)?.id || defaultModel;
        }
    });
    const isCompletingExistingList = existingList !== undefined;
    const basePromptRef = useRef('');
    const promptDraftRequestIdRef = useRef(0);
    const promptDraftRequestKeyRef = useRef<string | null>(null);
    const promptWasEditedRef = useRef(false);
    const { isListening, transcript, startListening, stopListening, resetTranscript, hasSupport } = useVoiceInput();

    // Automatically set viewMode based on whether categories exist
    useEffect(() => {
        if (generatedList?.categories?.length) {
            setViewMode('categories');
        } else {
            setViewMode('flat');
        }
    }, [generatedList]);

    const handleModelChange = (modelId: string) => {
        setSelectedModel(modelId);
        try {
            localStorage.setItem('looplist_groq_model', modelId);
        } catch {
            // ignore
        }
    };

    const toggleItemSelection = (key: string) => {
        setIncludedItemKeys((current) => {
            const next = new Set(current);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    };

    const toggleTodoSelection = (index: number) => {
        setIncludedTodoIndexes((current) => {
            const next = new Set(current);
            if (next.has(index)) {
                next.delete(index);
            } else {
                next.add(index);
            }
            return next;
        });
    };

    useEffect(() => {
        if (!isOpen) {
            promptDraftRequestIdRef.current += 1;
            promptDraftRequestKeyRef.current = null;
            setIsPromptDraftLoading(false);
            return;
        }
        if (!existingList) return;

        const requestKey = JSON.stringify([existingList.id, existingList.name, categoryName ?? null]);
        if (promptDraftRequestKeyRef.current === requestKey) return;

        promptDraftRequestKeyRef.current = requestKey;
        const requestId = ++promptDraftRequestIdRef.current;
        const fallbackPrompt = categoryName
            ? `Komplettera listan "${existingList.name}" inom kategorin "${categoryName}" med relevanta punkter som saknas. Undvik att upprepa sådant som redan finns.`
            : `Komplettera listan "${existingList.name}" med relevanta punkter som saknas. Undvik att upprepa sådant som redan finns.`;
        promptWasEditedRef.current = false;
        basePromptRef.current = fallbackPrompt;
        setPrompt(fallbackPrompt);
        setPromptDraftError('');
        setIsPromptDraftLoading(true);

        void generatePromptDraft(existingList.name, categoryName, selectedModel)
            .then((draft) => {
                if (requestId === promptDraftRequestIdRef.current && !promptWasEditedRef.current) {
                    basePromptRef.current = draft;
                    setPrompt(draft);
                }
            })
            .catch((draftError: unknown) => {
                if (requestId === promptDraftRequestIdRef.current && !promptWasEditedRef.current) {
                    setPromptDraftError(draftError instanceof Error ? draftError.message : String(draftError));
                }
            })
            .finally(() => {
                if (requestId === promptDraftRequestIdRef.current) {
                    setIsPromptDraftLoading(false);
                }
            });
    }, [isOpen, existingList?.id, existingList?.name, categoryName, selectedModel]);

    useEffect(() => () => {
        promptDraftRequestIdRef.current += 1;
    }, []);

    useEffect(() => {
        if (isListening && transcript) {
            const combined = basePromptRef.current
                ? `${basePromptRef.current.trim()} ${transcript.trim()}`
                : transcript;
            promptWasEditedRef.current = true;
            setIsPromptDraftLoading(false);
            setPromptDraftError('');
            setPrompt(combined);
            setError('');
        }
    }, [isListening, transcript]);

    const handleToggleVoiceInput = () => {
        if (isListening) {
            stopListening();
        } else {
            basePromptRef.current = prompt;
            resetTranscript();
            startListening();
        }
    };

    useEffect(() => {
        if (isOpen && categories.length > 0 && !selectedCategoryId) {
            setSelectedCategoryId(categories[0].id);
        }
    }, [isOpen, categories, selectedCategoryId]);

    const isDuplicateCategory = React.useMemo(() => {
        if (!isCreatingCategory) return false;
        const trimmed = (newCategoryName || '').trim().toLowerCase();
        if (!trimmed) return false;
        return (categories || []).some((c) => (c?.name || '').trim().toLowerCase() === trimmed);
    }, [isCreatingCategory, newCategoryName, categories]);

    if (!isOpen) return null;

    const handleClose = () => {
        if (isListening) {
            stopListening();
        }
        resetTranscript();
        setPrompt('');
        setError('');
        setErrorDetails(null);
        setIsErrorDetailsOpen(false);
        promptDraftRequestIdRef.current += 1;
        promptDraftRequestKeyRef.current = null;
        setIsPromptDraftLoading(false);
        setPromptDraftError('');
        setGeneratedList(null);
        setIncludedItemKeys(new Set());
        setIncludedTodoIndexes(new Set());
        setIsLoading(false);
        setIsCreatingCategory(false);
        setNewCategoryName('');
        onClose();
    };

    const handleGenerate = async () => {
        if (isListening) {
            stopListening();
        }
        if (!prompt.trim()) {
            setError(isCompletingExistingList
                ? t('ai.describeAdditionsError', 'Beskriv vad som saknas först.')
                : 'Vänligen beskriv vad du vill ha för lista först.');
            return;
        }

        setIsLoading(true);
        setError('');
        setErrorDetails(null);
        setIsErrorDetailsOpen(false);
        setPromptDraftError('');
        setGeneratedList(null);
        setIncludedItemKeys(new Set());
        setIncludedTodoIndexes(new Set());

        try {
            const result = existingList
                ? await generateListContent(prompt, selectedModel, existingList.items.map((item) => item.text))
                : await generateListContent(prompt, selectedModel);
            setGeneratedList(result);
            const selectionKeys = getGeneratedItemSelectionKeys(result);
            if (existingList) {
                const duplicateKeys = new Set([
                    ...getDuplicateItemSelectionKeys(result.items, existingList.items),
                    ...getCategoryDuplicateItemSelectionKeys(result.categories, existingList.items),
                ]);
                setIncludedItemKeys(new Set([...selectionKeys].filter((key) => !duplicateKeys.has(key))));
            } else {
                setIncludedItemKeys(selectionKeys);
            }
            setIncludedTodoIndexes(
                isCompletingExistingList ? new Set() : new Set((result.todos ?? []).map((_, index) => index))
            );
            // Auto-select categories view if AI returned categories
            setViewMode(result.categories && result.categories.length > 0 ? 'categories' : 'flat');
        } catch (err) {
            let message = 'Ett oväntat fel uppstod vid generering.';
            let details: string | null = null;
            if (err instanceof Error) {
                message = err.message;
                if ('rawDetails' in err && typeof (err as { rawDetails?: unknown }).rawDetails === 'string') {
                    details = (err as { rawDetails: string }).rawDetails;
                } else {
                    details = err.stack || err.message;
                }
            } else if (typeof err === 'string') {
                message = err;
                details = err;
            }
            setError(message);
            setErrorDetails(details);
        } finally {
            setIsLoading(false);
        }
    };

    const handleSave = async () => {
        if (!generatedList) return;

        if (!existingList && isCreatingCategory) {
            if (!newCategoryName.trim()) {
                setError('Vänligen ange ett namn för den nya kategorin.');
                return;
            }
            if (isDuplicateCategory) {
                setError('En kategori med detta namn finns redan.');
                return;
            }
            if (!onAddCategory) {
                setError('Det går tyvärr inte att skapa en kategori just nu.');
                return;
            }
        } else if (!existingList && !selectedCategoryId) {
            setError('Vänligen välj en kategori.');
            return;
        }

        setIsSaving(true);
        setError('');
        setErrorDetails(null);

        try {
            let targetCategoryId = selectedCategoryId;
            if (!existingList && isCreatingCategory && onAddCategory) {
                targetCategoryId = await onAddCategory(newCategoryName);
            }

            let sections: Section[] | undefined;
            let formattedItems: Item[];

            const generatedCategories = generatedList.categories;
            if (viewMode === 'categories' && generatedCategories && generatedCategories.length > 0) {
                const categoryItemKeys = getCategoryItemSelectionKeys(generatedCategories);
                const duplicateKeys = existingList
                    ? getCategoryDuplicateItemSelectionKeys(generatedCategories, existingList.items)
                    : new Set<string>();
                const selectedCategories = generatedCategories
                    .map((category, categoryIndex) => ({
                        category,
                        items: category.items.filter((_, itemIndex) => {
                            const key = categoryItemKeys[categoryIndex][itemIndex];
                            return includedItemKeys.has(key) && !duplicateKeys.has(key);
                        }),
                    }))
                    .filter(({ items }) => items.length > 0);

                sections = selectedCategories.map(({ category }, i) => ({
                    id: crypto.randomUUID(),
                    name: category.name,
                    order: i,
                }));
                formattedItems = selectedCategories.flatMap(({ items }, categoryIndex) =>
                    items.map(text => ({
                        id: crypto.randomUUID(),
                        text,
                        completed: false,
                        sectionId: sections![categoryIndex].id,
                    }))
                );
            } else {
                const flatItemKeys = getItemSelectionKeys(generatedList.items);
                const duplicateKeys = existingList
                    ? getDuplicateItemSelectionKeys(generatedList.items, existingList.items)
                    : new Set<string>();
                formattedItems = generatedList.items.flatMap((text, index) =>
                    includedItemKeys.has(flatItemKeys[index]) && !duplicateKeys.has(flatItemKeys[index])
                        ? [{ id: crypto.randomUUID(), text, completed: false }]
                        : []
                );
            }

            const suggestedTodos = (generatedList.todos ?? [])
                .filter((_, index) => includedTodoIndexes.has(index));
            if (existingList) {
                if (!onAddToExistingList) {
                    throw new Error('Det saknas en åtgärd för att lägga till förslag i den befintliga listan.');
                }
                await onAddToExistingList(formattedItems, sections);
            } else {
                if (!onSave) {
                    throw new Error('Det saknas en åtgärd för att spara den nya listan.');
                }
                await onSave(generatedList.title, formattedItems, targetCategoryId, prompt, sections, suggestedTodos);
            }
            handleClose();
        } catch (err) {
            setError('Kunde inte spara listan. Vänligen försök igen.');
            setErrorDetails(err instanceof Error ? err.stack || err.message : String(err));
        } finally {
            setIsSaving(false);
        }
    };

    const categoryItemSelectionKeys = getCategoryItemSelectionKeys(generatedList?.categories);
    const flatItemSelectionKeys = generatedList ? getItemSelectionKeys(generatedList.items) : [];
    const suggestedTodos = generatedList?.todos ?? [];
    const selectedTodoCount = suggestedTodos.filter((_, index) => includedTodoIndexes.has(index)).length;
    const todoSelectionState: CheckboxState = selectedTodoCount === 0
        ? false
        : selectedTodoCount === suggestedTodos.length
            ? true
            : 'mixed';
    const flatDuplicateKeys = existingList && generatedList
        ? getDuplicateItemSelectionKeys(generatedList.items, existingList.items)
        : new Set<string>();
    const categoryDuplicateKeys = existingList && generatedList
        ? getCategoryDuplicateItemSelectionKeys(generatedList.categories, existingList.items)
        : new Set<string>();
    const visibleItemKeys = viewMode === 'categories' && generatedList?.categories?.length
        ? categoryItemSelectionKeys.flat()
        : flatItemSelectionKeys;
    const visibleDuplicateKeys = viewMode === 'categories'
        ? categoryDuplicateKeys
        : flatDuplicateKeys;
    const selectedItemCount = visibleItemKeys.filter(
        (key) => includedItemKeys.has(key) && !visibleDuplicateKeys.has(key)
    ).length;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden transform transition-all">
                <div className="p-6 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                    {/* Header */}
                    <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-purple-600 dark:text-purple-300" aria-hidden="true" />
                            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                                {isCompletingExistingList
                                    ? t('ai.completeListTitle', 'Komplettera lista med AI')
                                    : 'Skapa lista med AI'}
                            </h3>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative">
                                <select
                                    id="ai-model-select"
                                    aria-label="Välj AI-modell"
                                    value={selectedModel}
                                    onChange={(e) => handleModelChange(e.target.value)}
                                    disabled={isLoading || isSaving}
                                    className="text-xs bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-lg pl-2.5 pr-7 py-1.5 font-medium outline-none focus:ring-2 focus:ring-purple-500 appearance-none cursor-pointer hover:bg-purple-100 dark:hover:bg-purple-900/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {AVAILABLE_GROQ_MODELS.map((m) => (
                                        <option key={m.id} value={m.id}>
                                            {m.name} ({m.description})
                                        </option>
                                    ))}
                                </select>
                                <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-purple-600 dark:text-purple-400" />
                            </div>
                            <button
                                onClick={handleClose}
                                className="text-gray-400 hover:text-gray-500 dark:hover:text-gray-300 transition-colors p-1 rounded-lg"
                                aria-label="Stäng"
                            >
                                <X size={20} />
                            </button>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <div className="space-y-3">
                            {!generatedList && (
                                <p className="text-sm text-gray-600 dark:text-gray-400">
                                    {isCompletingExistingList
                                        ? t('ai.completeListDescription', 'Beskriv vad som saknas. Befintliga punkter och avklarad status bevaras.')
                                        : 'Beskriv vilken typ av lista du vill skapa. AI kan även föreslå separata uppgifter att göra, som att vattna blommorna inför en resa.'}
                                </p>
                            )}

                            <div className="relative">
                                <textarea
                                    value={prompt}
                                    onChange={(e) => {
                                        promptWasEditedRef.current = true;
                                        setIsPromptDraftLoading(false);
                                        setPromptDraftError('');
                                        setPrompt(e.target.value);
                                        basePromptRef.current = e.target.value;
                                        setError('');
                                    }}
                                    placeholder={isCompletingExistingList
                                        ? t('ai.completeListPromptPlaceholder', 'Ex: Lägg till saker för en övernattning...')
                                        : 'Ex: Packlista för en snowboardresa i fjällen...'}
                                    className={`w-full p-4 pr-12 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 text-sm focus:ring-2 focus:ring-purple-500 outline-none resize-none transition-all placeholder:text-gray-400 disabled:opacity-60 disabled:bg-gray-200 dark:disabled:bg-gray-800 disabled:text-gray-500 disabled:cursor-not-allowed ${generatedList ? 'h-20' : 'h-32'}`}
                                    disabled={isLoading || isSaving}
                                />
                                {hasSupport && (
                                    <button
                                        type="button"
                                        onClick={handleToggleVoiceInput}
                                        disabled={isLoading || isSaving}
                                        title={isListening ? 'Sluta lyssna' : 'Tala in prompt (röstinmatning)'}
                                        aria-label={isListening ? 'Sluta lyssna' : 'Tala in prompt'}
                                        className={`absolute right-3 bottom-3 p-2 rounded-lg transition-all flex items-center justify-center cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                            isListening
                                                ? 'bg-red-500 hover:bg-red-600 text-white animate-pulse shadow-md shadow-red-500/30'
                                                : 'text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/30'
                                        }`}
                                    >
                                        {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                                    </button>
                                )}
                            </div>

                            {isCompletingExistingList && isPromptDraftLoading && (
                                <p className="px-1 text-xs text-gray-500 dark:text-gray-400" role="status">
                                    {t('ai.promptDraftLoading', 'Skapar ett promptförslag utifrån listan...')}
                                </p>
                            )}
                            {isCompletingExistingList && promptDraftError && (
                                <p className="px-1 text-xs text-amber-700 dark:text-amber-300" role="alert">
                                    {t('ai.promptDraftFailed', {
                                        error: promptDraftError,
                                        defaultValue: `Kunde inte skapa AI-förslag: ${promptDraftError}. Du kan skriva en egen prompt.`,
                                    })}
                                </p>
                            )}

                            {isListening && (
                                <div className="flex items-center gap-2 text-xs text-red-500 dark:text-red-400 font-medium px-1 animate-pulse" role="status">
                                    <span className="w-2 h-2 rounded-full bg-red-500 animate-ping inline-block" />
                                    <span>Lyssnar... tala in din prompt</span>
                                </div>
                            )}

                            {error && !generatedList && (
                                <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4 flex items-start gap-3 animate-in fade-in slide-in-from-top-2 duration-200 mt-2 shadow-sm border-l-4 border-l-red-500">
                                    <AlertTriangle className="text-red-500 dark:text-red-400 flex-shrink-0 mt-0.5" size={18} />
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <h4 className="text-sm font-semibold text-red-800 dark:text-red-300 mb-1">Ett fel uppstod</h4>
                                                <p className="text-sm text-red-600 dark:text-red-400 leading-relaxed break-words">{error}</p>
                                            </div>
                                            <button 
                                                onClick={handleGenerate}
                                                className="text-xs font-bold text-red-700 dark:text-red-400 hover:underline uppercase tracking-wider ml-4 mt-0.5 whitespace-nowrap cursor-pointer"
                                            >
                                                Försök igen
                                            </button>
                                        </div>

                                        {errorDetails && (
                                            <div className="mt-3 pt-2.5 border-t border-red-200/60 dark:border-red-800/60">
                                                <button
                                                    type="button"
                                                    onClick={() => setIsErrorDetailsOpen(!isErrorDetailsOpen)}
                                                    className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-100 transition-colors cursor-pointer"
                                                    aria-expanded={isErrorDetailsOpen}
                                                >
                                                    <ChevronDown
                                                        size={14}
                                                        className={`transition-transform duration-200 ${isErrorDetailsOpen ? 'rotate-180' : ''}`}
                                                    />
                                                    <span>{isErrorDetailsOpen ? 'Dölj felmeddelande från modellen' : 'Visa felmeddelande från modellen'}</span>
                                                </button>
                                                {isErrorDetailsOpen && (
                                                    <div className="mt-2 p-3 bg-red-100/70 dark:bg-black/40 rounded-lg border border-red-200/80 dark:border-red-800/80 text-xs font-mono text-red-950 dark:text-red-200 overflow-x-auto max-h-56 whitespace-pre-wrap break-words select-all">
                                                        {errorDetails}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {!generatedList && (
                                <div className="flex justify-end pt-2">
                                    <button
                                        onClick={handleGenerate}
                                        disabled={isLoading || !prompt.trim()}
                                        className="px-6 py-2.5 text-sm font-medium text-white bg-purple-600 hover:bg-purple-700 rounded-lg shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                                    >
                                        {isLoading ? (
                                            <>
                                                <Loader2 className="animate-spin" size={16} />
                                                Skapar förslag...
                                            </>
                                        ) : (
                                            <>
                                                <Wand2 size={16} />
                                                {isCompletingExistingList
                                                    ? t('ai.generateAdditions', 'Föreslå kompletteringar')
                                                    : 'Generera list-förslag'}
                                            </>
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>
                        {generatedList && (
                            <div className="animate-in fade-in zoom-in-95 duration-200 space-y-4">
                                {/* Preview result header with re-generate option */}
                                <div className="flex items-center justify-between mb-1">
                                    <div className="flex items-center gap-1.5">
                                        <Sparkles className="text-purple-500" size={12} />
                                        <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Förslag</span>
                                    </div>
                                    <button
                                        onClick={handleGenerate}
                                        disabled={isLoading || !prompt.trim()}
                                        className="text-xs font-medium text-purple-600 hover:text-purple-700 dark:text-purple-400 flex items-center gap-1 transition-colors disabled:opacity-50"
                                    >
                                        {isLoading ? <Loader2 className="animate-spin" size={12} /> : <Wand2 size={12} />}
                                        {isLoading ? 'Uppdaterar...' : 'Generera om'}
                                    </button>
                                </div>
                                {/* Preview result */}
                                <div className={`grid gap-4 ${existingList ? 'md:grid-cols-2' : ''}`}>
                                    {existingList && (
                                        <section className="min-w-0 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 p-4">
                                            <h4 className="mb-3 border-b border-gray-200 pb-2 text-base font-bold text-gray-900 dark:border-gray-700 dark:text-white">
                                                {t('ai.currentList', 'Nuvarande lista')}: {existingList.name}
                                            </h4>
                                            <ul className="max-h-72 space-y-2 overflow-y-auto pr-2 custom-scrollbar">
                                                {existingList.items.map((item) => {
                                                    const sectionName = existingList.sections?.find(
                                                        (section) => section.id === item.sectionId
                                                    )?.name;
                                                    return (
                                                        <li key={item.id} className="flex items-start gap-2 text-sm">
                                                            <span className={`mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${
                                                                item.completed
                                                                    ? 'border-gray-400 bg-gray-400 text-white'
                                                                    : 'border-gray-300 dark:border-gray-600'
                                                            }`}>
                                                                {item.completed && <Check size={10} strokeWidth={3} aria-hidden="true" />}
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className={item.completed ? 'text-gray-400 line-through dark:text-gray-500' : 'text-gray-700 dark:text-gray-300'}>
                                                                    {item.text}
                                                                </span>
                                                                {sectionName && (
                                                                    <span className="ml-1 text-xs text-gray-400">· {sectionName}</span>
                                                                )}
                                                            </span>
                                                        </li>
                                                    );
                                                })}
                                                {existingList.items.length === 0 && (
                                                    <li className="text-sm text-gray-500">{t('ai.emptyCurrentList', 'Listan har inga punkter än.')}</li>
                                                )}
                                            </ul>
                                        </section>
                                    )}

                                    <div className="min-w-0 rounded-xl border border-purple-100 bg-purple-50 p-4 dark:border-purple-800/50 dark:bg-purple-900/10">
                                        <h4 className="mb-3 border-b border-purple-200 pb-2 text-base font-bold text-gray-900 dark:border-purple-800 dark:text-white">
                                            {existingList
                                                ? t('ai.suggestionsFor', { name: existingList.name, defaultValue: `Förslag till ${existingList.name}` })
                                                : generatedList.title}
                                        </h4>

                                        {generatedList.categories && generatedList.categories.length > 0 && (
                                            <div className="mb-4 flex w-fit gap-1 rounded-lg bg-purple-100/60 p-1 dark:bg-purple-900/30">
                                                <button
                                                    onClick={() => setViewMode('categories')}
                                                    className={`rounded-md px-3 py-1 text-xs font-medium transition-all ${
                                                        viewMode === 'categories'
                                                            ? 'bg-white text-purple-700 shadow-sm dark:bg-gray-800 dark:text-purple-300'
                                                            : 'text-purple-500 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-200'
                                                    }`}
                                                >
                                                    Med kategorier
                                                </button>
                                                <button
                                                    onClick={() => setViewMode('flat')}
                                                    className={`rounded-md px-3 py-1 text-xs font-medium transition-all ${
                                                        viewMode === 'flat'
                                                            ? 'bg-white text-purple-700 shadow-sm dark:bg-gray-800 dark:text-purple-300'
                                                            : 'text-purple-500 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-200'
                                                    }`}
                                                >
                                                    Platt lista
                                                </button>
                                            </div>
                                        )}

                                        {existingList && (
                                            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                                                {t('ai.duplicateHint', 'Förslag som redan finns i listan kan inte läggas till igen.')}
                                            </p>
                                        )}

                                        {viewMode === 'categories' && generatedList.categories && generatedList.categories.length > 0 ? (
                                            <div className="max-h-72 space-y-4 overflow-y-auto pr-2 custom-scrollbar">
                                                {generatedList.categories.map((cat, categoryIndex) => (
                                                    <div key={cat.name}>
                                                        <h5 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                                                            {cat.name}
                                                        </h5>
                                                        <ul className="space-y-1.5">
                                                            {cat.items.map((item, i) => {
                                                                const key = categoryItemSelectionKeys[categoryIndex][i];
                                                                const isDuplicate = categoryDuplicateKeys.has(key);
                                                                return (
                                                                    <li key={i} className="flex items-center gap-2">
                                                                        <RoundCheckbox
                                                                            label={`Ta med: ${item}`}
                                                                            checked={includedItemKeys.has(key)}
                                                                            disabled={isDuplicate}
                                                                            onChange={() => toggleItemSelection(key)}
                                                                        />
                                                                        <span className="min-w-0 flex-1 text-sm text-gray-700 dark:text-gray-300">{item}</span>
                                                                        {isDuplicate && (
                                                                            <span className="text-xs text-gray-500 dark:text-gray-400">
                                                                                {t('ai.alreadyExists', 'Finns redan')}
                                                                            </span>
                                                                        )}
                                                                    </li>
                                                                );
                                                            })}
                                                        </ul>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <ul className="max-h-72 space-y-2 overflow-y-auto pr-2 custom-scrollbar">
                                                {generatedList.items.map((item, index) => {
                                                    const key = flatItemSelectionKeys[index];
                                                    const isDuplicate = flatDuplicateKeys.has(key);
                                                    return (
                                                        <li key={index} className="flex items-center gap-2">
                                                            <RoundCheckbox
                                                                label={`Ta med: ${item}`}
                                                                checked={includedItemKeys.has(key)}
                                                                disabled={isDuplicate}
                                                                onChange={() => toggleItemSelection(key)}
                                                            />
                                                            <span className="min-w-0 flex-1 text-sm text-gray-700 dark:text-gray-300">{item}</span>
                                                            {isDuplicate && (
                                                                <span className="text-xs text-gray-500 dark:text-gray-400">
                                                                    {t('ai.alreadyExists', 'Finns redan')}
                                                                </span>
                                                            )}
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}

                                        {!existingList && generatedList.todos && generatedList.todos.length > 0 && (
                                            <div className="mt-5 border-t border-purple-200 pt-4 dark:border-purple-800">
                                                <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
                                                    <RoundCheckbox
                                                        label="Föreslagna uppgifter"
                                                        checked={todoSelectionState}
                                                        onChange={() => setIncludedTodoIndexes(
                                                            selectedTodoCount === suggestedTodos.length
                                                                ? new Set()
                                                                : new Set(suggestedTodos.map((_, index) => index))
                                                        )}
                                                    />
                                                    Föreslagna uppgifter
                                                </div>
                                                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                                    Sparas som Att göra-uppgifter kopplade till listan.
                                                </p>
                                                <ul className="mt-2 space-y-1.5">
                                                    {generatedList.todos.map((todo, index) => (
                                                        <li key={`${todo}-${index}`} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                                                            <RoundCheckbox
                                                                label={`Ta med uppgift: ${todo}`}
                                                                checked={includedTodoIndexes.has(index)}
                                                                onChange={() => toggleTodoSelection(index)}
                                                            />
                                                            <span>{todo}</span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {!existingList && <div className="space-y-2 mb-6">
                                    <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                                        Spara listan i kategori
                                    </label>
                                    
                                    {!isCreatingCategory ? (
                                        <div className="flex items-center gap-2">
                                            <div className="relative flex-1">
                                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-500">
                                                    <Folder size={16} />
                                                </div>
                                                <select
                                                    value={selectedCategoryId}
                                                    onChange={(e) => setSelectedCategoryId(e.target.value)}
                                                    className="w-full pl-10 pr-4 py-2.5 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg text-sm text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-purple-500 outline-none appearance-none"
                                                    disabled={isSaving}
                                                >
                                                    {categories.length === 0 && <option value="">Inga kategorier</option>}
                                                    {categories.map((cat) => (
                                                        <option key={cat.id} value={cat.id}>
                                                            {cat.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            {onAddCategory && (
                                                <button 
                                                    onClick={() => setIsCreatingCategory(true)}
                                                    className="px-3 py-2.5 text-sm font-medium text-purple-600 bg-purple-50 hover:bg-purple-100 dark:bg-purple-900/20 dark:hover:bg-purple-900/40 rounded-lg transition-colors whitespace-nowrap"
                                                    disabled={isSaving}
                                                >
                                                    Ny kategori
                                                </button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={newCategoryName}
                                                    onChange={(e) => setNewCategoryName(e.target.value)}
                                                    placeholder="Ny kategori..."
                                                    className={`w-full flex-1 px-4 py-2.5 bg-white dark:bg-gray-900 border ${isDuplicateCategory ? 'border-red-500 focus:ring-red-500' : 'border-purple-300 dark:border-purple-700 focus:ring-purple-500'} rounded-lg text-sm text-gray-900 dark:text-gray-100 focus:ring-2 outline-none`}
                                                    disabled={isSaving}
                                                    autoFocus
                                                />
                                                <button 
                                                    onClick={() => {
                                                        setIsCreatingCategory(false);
                                                        setNewCategoryName('');
                                                    }}
                                                    className="p-2.5 text-gray-500 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 rounded-lg transition-colors"
                                                    disabled={isSaving}
                                                >
                                                    <X size={16} />
                                                </button>
                                            </div>
                                            {isDuplicateCategory && (
                                                <p className="text-xs text-red-500 dark:text-red-400 font-medium pl-1 animate-in fade-in duration-200">
                                                    En kategori med detta namn finns redan
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>}

                                {error && (
                                    <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4 mb-4 flex items-start gap-3 animate-in fade-in slide-in-from-top-2 duration-200 shadow-sm border-l-4 border-l-red-500">
                                        <AlertTriangle className="text-red-500 dark:text-red-400 flex-shrink-0 mt-0.5" size={18} />
                                        <div className="flex-1 min-w-0">
                                            <h4 className="text-sm font-semibold text-red-800 dark:text-red-300 mb-1">Kunde inte spara</h4>
                                            <p className="text-sm text-red-600 dark:text-red-400 leading-relaxed break-words">{error}</p>
                                            {errorDetails && (
                                                <div className="mt-3 pt-2.5 border-t border-red-200/60 dark:border-red-800/60">
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsErrorDetailsOpen(!isErrorDetailsOpen)}
                                                        className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-100 transition-colors cursor-pointer"
                                                        aria-expanded={isErrorDetailsOpen}
                                                    >
                                                        <ChevronDown
                                                            size={14}
                                                            className={`transition-transform duration-200 ${isErrorDetailsOpen ? 'rotate-180' : ''}`}
                                                        />
                                                        <span>{isErrorDetailsOpen ? 'Dölj felmeddelande från modellen' : 'Visa felmeddelande från modellen'}</span>
                                                    </button>
                                                    {isErrorDetailsOpen && (
                                                        <div className="mt-2 p-3 bg-red-100/70 dark:bg-black/40 rounded-lg border border-red-200/80 dark:border-red-800/80 text-xs font-mono text-red-950 dark:text-red-200 overflow-x-auto max-h-56 whitespace-pre-wrap break-words select-all">
                                                            {errorDetails}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-end gap-3 pt-2 border-t border-gray-100 dark:border-gray-800">
                                    <button
                                        onClick={() => setGeneratedList(null)}
                                        disabled={isSaving}
                                        className="px-4 py-2 text-sm font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 rounded-lg transition-colors disabled:opacity-50"
                                    >
                                        Kasta
                                    </button>
                                    <button
                                        onClick={handleSave}
                                        disabled={isSaving || (existingList !== undefined && selectedItemCount === 0)}
                                        className="px-6 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg shadow-sm transition-colors disabled:opacity-50 flex items-center gap-2"
                                    >
                                        {isSaving ? (
                                            <>
                                                <Loader2 className="animate-spin" size={16} />
                                                Sparar...
                                            </>
                                        ) : (
                                            existingList
                                                ? t('ai.addSelectedItems', { count: selectedItemCount, defaultValue: `Lägg till ${selectedItemCount} valda punkter` })
                                                : 'Spara i mina listor'
                                        )}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
