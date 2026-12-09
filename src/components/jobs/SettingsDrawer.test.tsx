// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({ getJobsSettings: vi.fn(), putJobsSettings: vi.fn(), listAccounts: vi.fn(), listJobAppliesResumeModels: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

import SettingsDrawer from './SettingsDrawer';
import SettingsBar from './SettingsBar';

const SETTINGS = { accountIds: ['a1'], resumeModel: null, minMatch: 80, defaults: { resumeModel: 'm1' } };
const ACCOUNTS = [
  { _id: 'a1', name: 'Alice Doe', region: 'US', styleTemplate: '<p>x</p>', resumes: [] },
  { _id: 'a2', name: 'Bob Ray', country: 'UK', styleTemplate: '', resumes: [{ id: 'r1', filename: 'a.pdf' }] },
  { _id: 'a3', name: 'Cy Lee', styleTemplate: '<p>x</p>', resumes: [{ id: 'r2', filename: 'b.pdf' }, { id: 'r3', filename: 'c.pdf' }] },
];
const MODELS = { task: 'resume', defaultId: 'm1', providers: [], models: [
  { id: 'm1', label: 'Claude A', estCostUsd: 0.04, isDefault: true },
  { id: 'm2', label: 'Claude B', estCostUsd: null, isDefault: false },
] };

const renderDrawer = (onClose = vi.fn()) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><SettingsDrawer open onClose={onClose} /></SWRConfig>);

beforeEach(() => {
  api.getJobsSettings.mockResolvedValue(SETTINGS);
  api.putJobsSettings.mockResolvedValue(SETTINGS);
  api.listAccounts.mockResolvedValue({ accounts: ACCOUNTS });
  api.listJobAppliesResumeModels.mockResolvedValue(MODELS);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('SettingsDrawer', () => {
  it('shows each profile with its resume kind and filters by search', async () => {
    renderDrawer();
    await screen.findByText('Alice Doe');
    expect(screen.getByText('Template only (always tailor)')).toBeTruthy();
    expect(screen.getByText('1 uploaded')).toBeTruthy();
    expect(screen.getByText('2 uploaded + template')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Search profiles'), { target: { value: 'bob' } });
    expect(screen.queryByText('Alice Doe')).toBeNull();
    expect(screen.getByText('Bob Ray')).toBeTruthy();
  });

  it('All and None toggle every profile; Done saves picked ids and minMatch', async () => {
    renderDrawer();
    await screen.findByText('Alice Doe');
    fireEvent.click(screen.getByText('All'));
    expect(screen.getAllByRole('checkbox').every((c) => (c as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(screen.getByText('None'));
    expect(screen.getAllByRole('checkbox').some((c) => (c as HTMLInputElement).checked)).toBe(false);
    fireEvent.click(screen.getByLabelText(/Bob Ray/));
    fireEvent.change(screen.getByLabelText('Minimum match'), { target: { value: '70' } });
    fireEvent.click(screen.getByText('Done'));
    await waitFor(() => expect(api.putJobsSettings).toHaveBeenCalledWith({ accountIds: ['a2'], resumeModel: null, minMatch: 70 }));
  });

  it('drops a saved profile that is no longer listed (archived) from the count and the save', async () => {
    api.getJobsSettings.mockResolvedValue({ ...SETTINGS, accountIds: ['a1', 'gone'] });
    renderDrawer();
    await screen.findByText('Alice Doe');
    expect(await screen.findByText('1 of 3 selected')).toBeTruthy();
    fireEvent.click(screen.getByText('Done'));
    await waitFor(() => expect(api.putJobsSettings).toHaveBeenCalledWith({ accountIds: ['a1'], resumeModel: null, minMatch: 80 }));
  });

  it('Done refreshes the step tables too, not just the counts', async () => {
    const table = vi.fn().mockResolvedValue('t');
    function Table() { useSWR(['jobs-table', '2026-12-07', 'ready', 'r1'], table); return null; }
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Table /><SettingsDrawer open onClose={vi.fn()} /></SWRConfig>);
    await screen.findByText('Alice Doe');
    await waitFor(() => expect(table).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('Done'));
    await waitFor(() => expect(table).toHaveBeenCalledTimes(2));
  });

  it('minMatch 40 shows an inline error and does not save', async () => {
    renderDrawer();
    await screen.findByText('Alice Doe');
    fireEvent.change(screen.getByLabelText('Minimum match'), { target: { value: '40' } });
    fireEvent.click(screen.getByText('Done'));
    expect(await screen.findByText('Minimum match must be between 50 and 95')).toBeTruthy();
    expect(api.putJobsSettings).not.toHaveBeenCalled();
  });

  it('marks the default model and has no cover-letter or screening selects', async () => {
    renderDrawer();
    await screen.findByText('Alice Doe');
    expect(await screen.findByText(/Claude A \(default\)/)).toBeTruthy();
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    expect(screen.getByText("Cover letters and application questions: per job, from the job's panel.")).toBeTruthy();
    expect(api.listJobAppliesResumeModels).toHaveBeenCalled();
  });
});

describe('SettingsBar', () => {
  const onChange = vi.fn();
  const bar = (accountIds: string[]) => render(<SettingsBar settings={{ ...SETTINGS, accountIds }} profileCount={8} onChange={onChange} />);
  it('summarises the settings', () => {
    bar(['a1', 'a2']);
    expect(screen.getByText(/Working as 2 of 8 profiles/)).toBeTruthy();
    expect(screen.getByText(/Fixed resume if match ≥ 80/)).toBeTruthy();
  });
  it('asks for a profile when none is selected', () => {
    bar([]);
    expect(screen.getByText('Choose at least one profile')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pick profiles' }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it('has no Pick profiles link once a profile is selected', () => {
    bar(['a1']);
    expect(screen.queryByRole('button', { name: 'Pick profiles' })).toBeNull();
  });
});
