import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as AppContext from '../context/AppContext';
import { Todo } from '../types';
import { ListTodoSection } from './ListTodoSection';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('./Modal', () => ({
    Modal: ({
        isOpen,
        onConfirm,
    }: {
        isOpen: boolean;
        onConfirm: () => void;
    }) => isOpen ? <button onClick={onConfirm}>Confirm delete</button> : null,
}));

const linkedTodo: Todo = {
    id: 'todo1',
    title: 'Water the plants',
    content: 'Before leaving',
    priority: 'medium',
    completed: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    listId: 'list1',
};

const mockAddTodo = vi.fn();
const mockUpdateTodo = vi.fn();
const mockToggleTodo = vi.fn();
const mockDeleteTodo = vi.fn();
const mockSetTodoList = vi.fn();

const mockUseApp = (todos: Todo[] = [linkedTodo]) => {
    vi.spyOn(AppContext, 'useApp').mockReturnValue({
        todos,
        addTodo: mockAddTodo,
        updateTodo: mockUpdateTodo,
        toggleTodo: mockToggleTodo,
        deleteTodo: mockDeleteTodo,
        setTodoList: mockSetTodoList,
    } as ReturnType<typeof AppContext.useApp>);
};

describe('ListTodoSection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUseApp();
    });

    it('shows only tasks linked to the current list', () => {
        mockUseApp([
            linkedTodo,
            { ...linkedTodo, id: 'todo2', title: 'Unrelated task', listId: 'list2' },
        ]);

        render(<ListTodoSection listId="list1" />);

        expect(screen.getByText('Water the plants')).toBeDefined();
        expect(screen.queryByText('Unrelated task')).toBeNull();
        expect(screen.getByRole('button', { name: /todos\.listSection/ })).toHaveAttribute('aria-expanded', 'true');
    });

    it('starts collapsed when empty and can be opened and closed manually', () => {
        mockUseApp([]);
        render(<ListTodoSection listId="list1" />);

        const toggle = screen.getByRole('button', { name: /todos\.listSection/ });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('textbox', { name: 'todos.listTitlePlaceholder' })).toBeNull();

        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText('todos.listEmpty')).toBeDefined();

        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });

    it('creates a task linked to the current list', async () => {
        mockUseApp([]);
        mockAddTodo.mockResolvedValue(undefined);
        render(<ListTodoSection listId="list1" />);

        fireEvent.click(screen.getByRole('button', { name: /todos\.listSection/ }));
        fireEvent.change(screen.getByLabelText('todos.listTitlePlaceholder'), {
            target: { value: 'Take out the trash' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'todos.add' }));

        await waitFor(() => {
            expect(mockAddTodo).toHaveBeenCalledWith('Take out the trash', '', 'low', 'list1');
        });
    });

    it('can complete, edit, unlink and delete a linked task', async () => {
        mockToggleTodo.mockResolvedValue(undefined);
        mockUpdateTodo.mockResolvedValue(undefined);
        mockSetTodoList.mockResolvedValue(undefined);
        mockDeleteTodo.mockResolvedValue(undefined);
        render(<ListTodoSection listId="list1" />);

        const checkbox = screen.getByRole('checkbox', { name: 'todos.markComplete' });
        expect(checkbox).toHaveClass('rounded-full');

        fireEvent.click(checkbox);
        expect(mockToggleTodo).toHaveBeenCalledWith('todo1');

        fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
        fireEvent.change(screen.getByLabelText('todos.editTitle'), {
            target: { value: 'Water all plants' },
        });
        fireEvent.click(screen.getByText('common.save'));
        await waitFor(() => {
            expect(mockUpdateTodo).toHaveBeenCalledWith('todo1', 'Water all plants', 'Before leaving', 'medium');
        });

        fireEvent.click(screen.getByRole('button', { name: 'todos.unlink' }));
        expect(mockSetTodoList).toHaveBeenCalledWith('todo1', null);

        fireEvent.click(screen.getByRole('button', { name: 'common.delete' }));
        fireEvent.click(screen.getByText('Confirm delete'));
        await waitFor(() => {
            expect(mockDeleteTodo).toHaveBeenCalledWith('todo1');
        });
    });
});
