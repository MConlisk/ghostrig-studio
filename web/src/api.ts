import type { Atlas, Board, BuildResult, Netlist, SourceDoc } from './types';

async function get<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

async function post<T>(url: string): Promise<T> {
  const response = await fetch(url, { method: 'POST' });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export const api = {
  atlas: () => get<Atlas>('/api/atlas'),
  board: (id: string) => get<Board>(`/api/board/${encodeURIComponent(id)}`),
  netlist: (id: string, member: string) =>
    get<Netlist>(`/api/netlist/${encodeURIComponent(id)}?member=${encodeURIComponent(member)}`),
  source: (file: string, line: number) =>
    get<SourceDoc>(`/api/source?file=${encodeURIComponent(file)}&line=${line}`),
  build: () => post<BuildResult>('/api/build'),
  reload: () => post<Atlas>('/api/reload')
};
