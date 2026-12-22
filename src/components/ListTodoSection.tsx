import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Edit2, Plus, Trash2, Unlink } from 'lucide-react';
import { Todo } from '../types';
import { useApp } from '../context/AppContext';
import { Modal } from './Modal';

interface ListTodoSectionProps {
    listId: string;
}

export const ListTodoSection: React.FC<ListTodoSectionProps> = ({ listId }) => {
    const { t } = useTranslation();
    const { todos, addTodo, updateTodo, toggleTodo, deleteTodo, setTodoList } = useApp();
    const [newTitle, setNewTitle] = useState('');
    const [editingTodo, setEditingTodo] = useState<Todo | null>(null);
    const [editedTitle, setEditedTitle] = useState('');
    const [todoToDelete, setTodoToDelete] = useState<string | null>(null);
    const [expanded, setExpanded] = useState<boolean | null>(null);

    const listTodos = (todos ?? []).filter((todo) => todo.listId === listId);
    const openCount = listTodos.filter((todo) => !todo.completed).length;
    const isExpanded = expanded ?? listTodos.length > 0;
    const contentId = `list-todos-${listId}`;

    const handleAdd = async (event: React.FormEvent) => {
        event.preventDefault();
        const title = newTitle.trim();
        if (!title) return;

        await addTodo(title, '', 'low', listId);
        setNewTitle('');
    };

    const handleSaveEdit = async () => {
        if (!editingTodo || !editedTitle.trim()) return;
        await updateTodo(editingTodo.id, editedTitle.trim(), editingTodo.content, editingTodo.priority);
        setEditingTodo(null);
    };

    const handleDelete = async () => {
        if (!todoToDelete) return;
        await deleteTodo(todoToDelete);
        setTodoToDelete(null);
    };

    return (
        <section className="space-y-3 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-gray-800/40 p-4">
            <button
                type="button"
                onClick={() => setExpanded(!isExpanded)}
                aria-expanded={isExpanded}
                aria-controls={contentId}
                className="flex w-full items-center gap-2 text-left"
            >
                <ChevronDown
                    size={18}
                    aria-hidden="true"
                    className={`text-gray-500 transition-transform ${isExpanded ? '' : '-rotate-90'}`}
                />
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                    {t('todos.listSection')}
                </h3>
                <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs text-gray-600 dark:text-gray-300">
                    {openCount}
                </span>
            </button>

            <div id={contentId} hidden={!isExpanded} className="space-y-3">
                <form onSubmit={handleAdd} className="flex gap-2">
                    <input
                        type="text"
                        value={newTitle}
                        onChange={(event) => setNewTitle(event.target.value)}
                        placeholder={t('todos.listTitlePlaceholder')}
                        aria-label={t('todos.listTitlePlaceholder')}
                        className="min-w-0 flex-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <button
                        type="submit"
                        disabled={!newTitle.trim()}
                        aria-label={t('todos.add')}
                        title={t('todos.add')}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <Plus size={18} aria-hidden="true" />
                    </button>
                </form>

                {listTodos.length === 0 ? (
                    <p className="py-2 text-sm text-gray-500 dark:text-gray-400">
                        {t('todos.listEmpty')}
                    </p>
                ) : (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                        {listTodos.map((todo) => (
                            <li key={todo.id} className="flex items-center gap-3 py-2">
                                <button
                                    type="button"
                                    role="checkbox"
                                    aria-checked={todo.completed}
                                    onClick={() => toggleTodo(todo.id)}
                                    aria-label={t(todo.completed ? 'todos.markIncomplete' : 'todos.markComplete')}
                                    className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${
                                        todo.completed
                                            ? 'border-blue-600 bg-blue-600 text-white'
                                            : 'border-gray-300 text-transparent hover:border-blue-500 dark:border-gray-600'
                                    }`}
                                >
                                    {todo.completed && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                                </button>
                                {editingTodo?.id === todo.id ? (
                                    <form
                                        className="flex min-w-0 flex-1 gap-2"
                                        onSubmit={(event) => {
                                            event.preventDefault();
                                            void handleSaveEdit();
                                        }}
                                    >
                                        <input
                                            value={editedTitle}
                                            onChange={(event) => setEditedTitle(event.target.value)}
                                            aria-label={t('todos.editTitle')}
                                            className="min-w-0 flex-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 py-1 text-sm"
                                            autoFocus
                                        />
                                        <button type="submit" className="text-sm text-blue-600 hover:underline">
                                            {t('common.save')}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setEditingTodo(null)}
                                            className="text-sm text-gray-500 hover:underline"
                                        >
                                            {t('common.cancel')}
                                        </button>
                                    </form>
                                ) : (
                                    <>
                                        <div className="min-w-0 flex-1">
                                            <p className={`truncate text-sm ${todo.completed ? 'text-gray-400 line-through dark:text-gray-500' : 'text-gray-800 dark:text-gray-100'}`}>
                                                {todo.title}
                                            </p>
                                            {todo.content && (
                                                <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                                                    {todo.content}
                                                </p>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditingTodo(todo);
                                                setEditedTitle(todo.title);
                                            }}
                                            aria-label={t('common.edit')}
                                            title={t('common.edit')}
                                            className="flex-shrink-0 rounded p-1 text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/30"
                                        >
                                            <Edit2 size={16} aria-hidden="true" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTodoToDelete(todo.id)}
                                            aria-label={t('common.delete')}
                                            title={t('common.delete')}
                                            className="flex-shrink-0 rounded p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/30"
                                        >
                                            <Trash2 size={16} aria-hidden="true" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTodoList(todo.id, null)}
                                            aria-label={t('todos.unlink')}
                                            title={t('todos.unlink')}
                                            className="flex-shrink-0 rounded p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
                                        >
                                            <Unlink size={16} aria-hidden="true" />
                                        </button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            <Modal
                isOpen={todoToDelete !== null}
                onClose={() => setTodoToDelete(null)}
                onConfirm={handleDelete}
                title={t('todos.deleteTitle')}
                message={t('todos.deleteMessage')}
                confirmText={t('todos.deleteConfirm')}
                isDestructive
            />
        </section>
    );
};
