import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AIListGeneratorModal } from './AIListGeneratorModal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as aiService from '../services/aiService';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: { defaultValue?: string; name?: string; count?: number; error?: string }) => {
            const translations: Record<string, string> = {
                'ai.completeListTitle': 'Komplettera lista med AI',
                'ai.completeListDescription': 'Beskriv vad som saknas. Befintliga punkter skickas till Groq som kontext; avklarad status och sektioner bevaras.',
                'ai.completeListPromptPlaceholder': 'Ex: Lägg till saker för en övernattning...',
                'ai.promptDraftLoading': 'Skapar ett promptförslag utifrån listan...',
                'ai.promptDraftFailed': 'Kunde inte skapa AI-förslag: {{error}}. Du kan skriva en egen prompt.',
                'ai.generateAdditions': 'Föreslå kompletteringar',
                'ai.currentList': 'Nuvarande lista',
                'ai.suggestionsFor': 'Förslag till {{name}}',
                'ai.duplicateHint': 'Förslag som redan finns i listan kan inte läggas till igen.',
                'ai.alreadyExists': 'Finns redan',
                'ai.addSelectedItems': 'Lägg till {{count}} valda punkter',
            };
            return (translations[key] ?? options?.defaultValue ?? key)
                .replace('{{name}}', options?.name ?? '')
                .replace('{{error}}', options?.error ?? '')
                .replace('{{count}}', String(options?.count ?? ''));
        },
    }),
}));

// Mock aiService
vi.mock('../services/aiService', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/aiService')>();
    return {
        ...actual,
        generateListContent: vi.fn(),
        generatePromptDraft: vi.fn(),
    };
});

const mockStartListening = vi.fn();
const mockStopListening = vi.fn();
const mockResetTranscript = vi.fn();
let mockVoiceState = {
    isListening: false,
    transcript: '',
    startListening: mockStartListening,
    stopListening: mockStopListening,
    resetTranscript: mockResetTranscript,
    hasSupport: true,
};

vi.mock('../hooks/useVoiceInput', () => ({
    useVoiceInput: () => mockVoiceState,
}));

describe('AIListGeneratorModal', () => {
    const mockOnClose = vi.fn();
    const mockOnSave = vi.fn();
    const mockCategories = [{ id: 'cat1', name: 'Work' }];

    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.removeItem('looplist_groq_model');
        vi.mocked(aiService.generatePromptDraft).mockResolvedValue(
            'Komplettera listan med relevanta saker som saknas.'
        );
        mockVoiceState = {
            isListening: false,
            transcript: '',
            startListening: mockStartListening,
            stopListening: mockStopListening,
            resetTranscript: mockResetTranscript,
            hasSupport: true,
        };
    });

    it('allows rephrasing and regenerating after initial generation', async () => {
        const mockGeneratedList = {
            title: 'Packing List',
            items: ['Shirt', 'Pants']
        };
        vi.mocked(aiService.generateListContent).mockResolvedValue(mockGeneratedList);

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        // Initial generation
        const textarea = screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/);
        fireEvent.change(textarea, { target: { value: 'Packing for Hawaii' } });
        
        const generateButton = screen.getByText('Generera list-förslag');
        fireEvent.click(generateButton);

        await waitFor(() => {
            expect(screen.getByText('Packing List')).toBeDefined();
        });

        // Verify textarea is still there
        expect(screen.getByDisplayValue('Packing for Hawaii')).toBeDefined();

        // Rephrase
        fireEvent.change(textarea, { target: { value: 'Packing for Hawaii with snorkeling' } });
        
        // Find and click "Generera om"
        const regenerateButton = screen.getByText('Generera om');
        fireEvent.click(regenerateButton);

        await waitFor(() => {
            expect(aiService.generateListContent).toHaveBeenCalledTimes(2);
            expect(aiService.generateListContent).toHaveBeenLastCalledWith('Packing for Hawaii with snorkeling', expect.any(String));
        });
    });

    it('uses the active Groq model from the model selector', async () => {
        vi.mocked(aiService.generateListContent).mockResolvedValue({
            title: 'Test List',
            items: ['Item 1']
        });

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        const modelSelect = screen.getByLabelText('Välj AI-modell');
        expect(modelSelect).toHaveValue('openai/gpt-oss-20b');
        expect(modelSelect.querySelectorAll('option')).toHaveLength(1);

        const textarea = screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/);
        fireEvent.change(textarea, { target: { value: 'Model test' } });

        const generateButton = screen.getByText('Generera list-förslag');
        fireEvent.click(generateButton);

        await waitFor(() => {
            expect(aiService.generateListContent).toHaveBeenCalledWith('Model test', 'openai/gpt-oss-20b');
        });
    });

    it('falls back to the active Groq model when an outdated model is saved', async () => {
        localStorage.setItem('looplist_groq_model', 'old-model');

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                onSave={mockOnSave}
                categories={mockCategories}
            />
        );

        expect(screen.getByLabelText('Välj AI-modell')).toHaveValue('openai/gpt-oss-20b');
    });

    it('saves suggested todos with the generated list by default', async () => {
        vi.mocked(aiService.generateListContent).mockResolvedValue({
            title: 'Weekend trip',
            items: ['Socks'],
            todos: ['Water the plants', 'Take out the trash'],
        });
        mockOnSave.mockResolvedValue(undefined);

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                onSave={mockOnSave}
                categories={mockCategories}
            />
        );

        fireEvent.change(screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/), {
            target: { value: 'Weekend trip' },
        });
        fireEvent.click(screen.getByText('Generera list-förslag'));

        await screen.findByText('Water the plants');
        const includeTodos = screen.getByRole('checkbox', { name: /Föreslagna uppgifter/ });
        expect(includeTodos).toBeChecked();
        fireEvent.click(screen.getByText('Spara i mina listor'));

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledWith(
                'Weekend trip',
                expect.arrayContaining([expect.objectContaining({ text: 'Socks' })]),
                'cat1',
                'Weekend trip',
                undefined,
                ['Water the plants', 'Take out the trash']
            );
        });
    });

    it('lets the user exclude individual suggested items and todos before saving', async () => {
        vi.mocked(aiService.generateListContent).mockResolvedValue({
            title: 'Weekend trip',
            items: ['Passport', 'Socks'],
            categories: [{ name: 'Essentials', items: ['Passport', 'Socks'] }],
            todos: ['Water the plants', 'Take out the trash'],
        });
        mockOnSave.mockResolvedValue(undefined);

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                onSave={mockOnSave}
                categories={mockCategories}
            />
        );

        fireEvent.change(screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/), {
            target: { value: 'Weekend trip' },
        });
        fireEvent.click(screen.getByText('Generera list-förslag'));

        const passportCheckbox = await screen.findByRole('checkbox', { name: 'Ta med: Passport' });
        const socksCheckbox = screen.getByRole('checkbox', { name: 'Ta med: Socks' });
        const waterCheckbox = screen.getByRole('checkbox', { name: 'Ta med uppgift: Water the plants' });
        expect(passportCheckbox).toBeChecked();
        expect(socksCheckbox).toBeChecked();
        expect(waterCheckbox).toBeChecked();

        fireEvent.click(socksCheckbox);
        fireEvent.click(screen.getByText('Platt lista'));
        expect(screen.getByRole('checkbox', { name: 'Ta med: Socks' })).not.toBeChecked();
        fireEvent.click(screen.getByText('Med kategorier'));
        fireEvent.click(waterCheckbox);
        fireEvent.click(screen.getByText('Spara i mina listor'));

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledWith(
                'Weekend trip',
                [expect.objectContaining({ text: 'Passport', completed: false, sectionId: expect.any(String) })],
                'cat1',
                'Weekend trip',
                [expect.objectContaining({ name: 'Essentials', order: 0 })],
                ['Take out the trash']
            );
        });
    });

    it('prefills an editable Swedish prompt draft using the list and category names', async () => {
        const draft = 'Komplettera gymväskan med relevanta saker för träning.';
        vi.mocked(aiService.generatePromptDraft).mockResolvedValueOnce(draft);

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                existingList={{
                    id: 'list1',
                    name: 'Gymväska',
                    categoryId: 'cat1',
                    items: [],
                }}
                categoryName="Träning"
                onAddToExistingList={vi.fn().mockResolvedValue(undefined)}
            />
        );

        const promptField = screen.getByPlaceholderText('Ex: Lägg till saker för en övernattning...');
        await waitFor(() => expect(promptField).toHaveValue(draft));

        expect(aiService.generatePromptDraft).toHaveBeenCalledWith(
            'Gymväska',
            'Träning',
            'openai/gpt-oss-20b'
        );
        expect(aiService.generateListContent).not.toHaveBeenCalled();
    });

    it('keeps the local prompt fallback and shows a non-blocking message if drafting fails', async () => {
        let rejectDraft!: (error: Error) => void;
        vi.mocked(aiService.generatePromptDraft).mockImplementationOnce(
            () => new Promise((_, reject) => {
                rejectDraft = reject;
            })
        );

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                existingList={{
                    id: 'list1',
                    name: 'Gymväska',
                    categoryId: 'cat1',
                    items: [],
                }}
                categoryName="Träning"
                onAddToExistingList={vi.fn().mockResolvedValue(undefined)}
            />
        );

        const promptField = screen.getByPlaceholderText('Ex: Lägg till saker för en övernattning...');
        expect((promptField as HTMLTextAreaElement).value).toContain('Gymväska');
        await act(async () => rejectDraft(new Error('Groq is offline')));
        expect(await screen.findByRole('alert')).toHaveTextContent('Groq is offline');
        expect((promptField as HTMLTextAreaElement).value).toContain('Träning');
    });

    it('does not overwrite prompt text edited while the AI draft is loading', async () => {
        let resolveDraft!: (draft: string) => void;
        vi.mocked(aiService.generatePromptDraft).mockImplementationOnce(
            () => new Promise((resolve) => {
                resolveDraft = resolve;
            })
        );

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                existingList={{
                    id: 'list1',
                    name: 'Gymväska',
                    categoryId: 'cat1',
                    items: [],
                }}
                categoryName="Träning"
                onAddToExistingList={vi.fn().mockResolvedValue(undefined)}
            />
        );

        const promptField = screen.getByPlaceholderText('Ex: Lägg till saker för en övernattning...');
        fireEvent.change(promptField, { target: { value: 'Min egen justerade prompt' } });

        await act(async () => {
            resolveDraft('AI-genererat förslag som inte ska ersätta texten');
        });

        expect(promptField).toHaveValue('Min egen justerade prompt');
    });

    it('proposes only missing items for an existing list and appends the selected ones', async () => {
        const existingList = {
            id: 'list1',
            name: 'Weekend trip',
            categoryId: 'cat1',
            sections: [{ id: 'section1', name: 'Essentials', order: 0 }],
            items: [
                { id: 'item1', text: 'Passport', completed: true, sectionId: 'section1' },
                { id: 'item2', text: 'Socks', completed: false, sectionId: 'section1' },
            ],
        };
        const onAddToExistingList = vi.fn().mockResolvedValue(undefined);
        vi.mocked(aiService.generateListContent).mockResolvedValue({
            title: 'Weekend trip',
            items: ['passport', 'Rain jacket', 'Travel adapter'],
            categories: [{ name: 'Essentials', items: ['passport', 'Rain jacket', 'Travel adapter'] }],
            todos: ['Water the plants'],
        });

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                existingList={existingList}
                categoryName="Travel"
                onAddToExistingList={onAddToExistingList}
            />
        );

        fireEvent.change(screen.getByPlaceholderText('Ex: Lägg till saker för en övernattning...'), {
            target: { value: 'What should I pack for a weekend trip?' },
        });
        fireEvent.click(screen.getByText('Föreslå kompletteringar'));

        const duplicateCheckbox = await screen.findByRole('checkbox', { name: 'Ta med: passport' });
        const rainJacketCheckbox = screen.getByRole('checkbox', { name: 'Ta med: Rain jacket' });
        const adapterCheckbox = screen.getByRole('checkbox', { name: 'Ta med: Travel adapter' });
        expect(duplicateCheckbox).toBeDisabled();
        expect(duplicateCheckbox).not.toBeChecked();
        expect(rainJacketCheckbox).toBeChecked();
        expect(adapterCheckbox).toBeChecked();
        expect(screen.getByText('Nuvarande lista: Weekend trip')).toBeDefined();
        expect(aiService.generateListContent).toHaveBeenCalledWith(
            'What should I pack for a weekend trip?',
            'openai/gpt-oss-20b',
            ['Passport', 'Socks']
        );
        expect(aiService.generatePromptDraft).toHaveBeenCalledWith(
            'Weekend trip',
            'Travel',
            'openai/gpt-oss-20b'
        );

        fireEvent.click(rainJacketCheckbox);
        fireEvent.click(screen.getByRole('button', { name: 'Lägg till 1 valda punkter' }));

        await waitFor(() => {
            expect(onAddToExistingList).toHaveBeenCalledWith(
                [expect.objectContaining({ text: 'Travel adapter', completed: false, sectionId: expect.any(String) })],
                [expect.objectContaining({ name: 'Essentials', order: 0 })]
            );
        });
        expect(mockOnSave).not.toHaveBeenCalled();
    });

    it('does not save AI-suggested todos when they are unchecked', async () => {
        vi.mocked(aiService.generateListContent).mockResolvedValue({
            title: 'Weekend trip',
            items: ['Socks'],
            todos: ['Water the plants'],
        });
        mockOnSave.mockResolvedValue(undefined);

        render(
            <AIListGeneratorModal
                isOpen={true}
                onClose={mockOnClose}
                onSave={mockOnSave}
                categories={mockCategories}
            />
        );

        fireEvent.change(screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/), {
            target: { value: 'Weekend trip' },
        });
        fireEvent.click(screen.getByText('Generera list-förslag'));

        await screen.findByText('Water the plants');
        fireEvent.click(screen.getByRole('checkbox', { name: /Föreslagna uppgifter/ }));
        fireEvent.click(screen.getByText('Spara i mina listor'));

        await waitFor(() => {
            expect(mockOnSave).toHaveBeenCalledWith(
                'Weekend trip',
                expect.any(Array),
                'cat1',
                'Weekend trip',
                undefined,
                []
            );
        });
    });

    it('displays a nice error message and retry button when generation fails', async () => {
        const errorMessage = 'Nätverksfel: Kunde inte ansluta till AI-tjänsten.';
        vi.mocked(aiService.generateListContent).mockRejectedValue(new Error(errorMessage));

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        const textarea = screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/);
        fireEvent.change(textarea, { target: { value: 'Test prompt' } });
        
        const generateButton = screen.getByText('Generera list-förslag');
        fireEvent.click(generateButton);

        await waitFor(() => {
            expect(screen.getByText('Ett fel uppstod')).toBeDefined();
            expect(screen.getByText(errorMessage)).toBeDefined();
            expect(screen.getByText('Försök igen')).toBeDefined();
        });

        // Test retry button
        vi.mocked(aiService.generateListContent).mockResolvedValue({ title: 'Success', items: ['Item 1'] });
        const retryButton = screen.getByText('Försök igen');
        fireEvent.click(retryButton);

        await waitFor(() => {
            expect(screen.getByText('Success')).toBeDefined();
            expect(screen.queryByText('Ett fel uppstod')).toBeNull();
        });
    });

    it('shows accordion with raw model error details when generation fails', async () => {
        const error = new Error('Modellen är tillfälligt överbelastad (503 High Demand).');
        (error as Error & { rawDetails: string }).rawDetails = JSON.stringify({
            error: {
                code: 503,
                message: 'This model is currently experiencing high demand.',
                status: 'UNAVAILABLE'
            }
        }, null, 2);

        vi.mocked(aiService.generateListContent).mockRejectedValue(error);

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        const textarea = screen.getByPlaceholderText(/Ex: Packlista för en snowboardresa/);
        fireEvent.change(textarea, { target: { value: 'Test prompt' } });

        const generateButton = screen.getByText('Generera list-förslag');
        fireEvent.click(generateButton);

        await waitFor(() => {
            expect(screen.getByText(/Modellen är tillfälligt överbelastad/)).toBeDefined();
        });

        // The accordion toggle button is visible
        const accordionBtn = screen.getByRole('button', { name: /Visa felmeddelande från modellen/i });
        expect(accordionBtn).toBeDefined();

        // Details should not be shown initially
        expect(screen.queryByText(/This model is currently experiencing high demand/)).toBeNull();

        // Click to open accordion
        fireEvent.click(accordionBtn);
        expect(screen.getByText(/This model is currently experiencing high demand/)).toBeDefined();
        expect(screen.getByRole('button', { name: /Dölj felmeddelande från modellen/i })).toBeDefined();

        // Click to close accordion
        fireEvent.click(screen.getByRole('button', { name: /Dölj felmeddelande från modellen/i }));
        expect(screen.queryByText(/This model is currently experiencing high demand/)).toBeNull();
    });

    it('renders cleanly when opening without hook order errors', () => {
        const { rerender } = render(
            <AIListGeneratorModal 
                isOpen={false} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        expect(screen.queryByText('Skapa lista med AI')).toBeNull();

        // Rerender with isOpen = true (this previously threw the hooks error)
        rerender(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        expect(screen.getByText('Skapa lista med AI')).toBeDefined();
    });

    it('renders voice input mic button when supported and handles toggling', () => {
        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        const micButton = screen.getByLabelText('Tala in prompt');
        expect(micButton).toBeDefined();

        fireEvent.click(micButton);
        expect(mockResetTranscript).toHaveBeenCalled();
        expect(mockStartListening).toHaveBeenCalled();
    });

    it('stops listening when clicking the active mic button', () => {
        mockVoiceState.isListening = true;

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        expect(screen.getByText(/Lyssnar... tala in din prompt/)).toBeDefined();
        const activeMicButton = screen.getByLabelText('Sluta lyssna');
        fireEvent.click(activeMicButton);

        expect(mockStopListening).toHaveBeenCalled();
    });

    it('updates textarea prompt as speech transcript arrives', () => {
        mockVoiceState.isListening = true;
        mockVoiceState.transcript = 'Packlista för fjällen';

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        expect(screen.getByDisplayValue('Packlista för fjällen')).toBeDefined();
    });

    it('stops voice listening when user closes the modal', () => {
        mockVoiceState.isListening = true;

        render(
            <AIListGeneratorModal 
                isOpen={true} 
                onClose={mockOnClose} 
                onSave={mockOnSave} 
                categories={mockCategories} 
            />
        );

        // Click close button
        const closeBtn = screen.getByRole('button', { name: 'Stäng' });
        fireEvent.click(closeBtn);

        expect(mockStopListening).toHaveBeenCalled();
        expect(mockOnClose).toHaveBeenCalled();
    });
});
