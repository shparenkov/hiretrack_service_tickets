import { useEffect, useState } from 'react';
import { createTicket, DuplicateTicketError, getTicketActivity, getTickets } from './api';
import { TicketActivityPanel } from './components/TicketActivityPanel';
import { TicketForm } from './components/TicketForm';
import { TicketList } from './components/TicketList';
import { TicketActivityRecord, TicketRecord } from './types';

export default function App() {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [activity, setActivity] = useState<TicketActivityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'new' | 'list'>('new');

  useEffect(() => {
    void reloadTickets();
  }, []);

  useEffect(() => {
    if (!selectedTicketId) {
      setActivity([]);
      return;
    }

    void getTicketActivity(selectedTicketId)
      .then(setActivity)
      .catch((caught) => {
        setError(caught instanceof Error ? caught.message : 'Failed to load activity.');
      });
  }, [selectedTicketId]);

  async function reloadTickets() {
    setLoading(true);
    setError(null);
    try {
      const items = await getTickets();
      setTickets(items);
      setSelectedTicketId((current) => current || items[0]?.id || null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Failed to load tickets.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCreate(payload: Parameters<typeof createTicket>[0]) {
    try {
      const created = await createTicket(payload);
      await reloadTickets();
      setSelectedTicketId(created.id);
      return created;
    } catch (caught) {
      if (caught instanceof DuplicateTicketError) {
        await reloadTickets();
        setSelectedTicketId(caught.ticket.id);
      }
      throw caught;
    }
  }

  const selectedTicket = tickets.find((ticket) => ticket.id === selectedTicketId) || null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-line">
          <h1>Ремонт</h1>
          <p>приём оборудования</p>
        </div>
        <div className="topbar-actions">
          <a className="secondary-link" href="/">Главная</a>
          <a className="secondary-link nav-extra" href="/bitrix/tickets/stocktake-history/">Инвентаризация</a>
          <a className="secondary-link nav-extra" href="/daybook/">План склада</a>
          <button onClick={() => void reloadTickets()} disabled={loading}>
            {loading ? 'Обновление...' : 'Обновить'}
          </button>
        </div>
      </header>

      <nav className="view-tabs" aria-label="Раздел">
        <button type="button" className={view === 'new' ? 'is-active' : undefined} onClick={() => setView('new')}>
          Новая заявка
        </button>
        <button type="button" className={view === 'list' ? 'is-active' : undefined} onClick={() => setView('list')}>
          Заявки{tickets.length ? ` (${tickets.length})` : ''}
        </button>
      </nav>

      {error ? <div className="error-banner">{error}</div> : null}

      <main className="layout" data-view={view}>
        <section className="panel panel-form">
          <TicketForm onCreate={handleCreate} />
        </section>

        <section className="panel panel-wide panel-list">
          <div className="panel-title">Заявки</div>
          <TicketList items={tickets} selectedTicketId={selectedTicketId} onSelect={setSelectedTicketId} />
        </section>

        <section className="panel panel-activity">
          <TicketActivityPanel ticket={selectedTicket} items={activity} />
        </section>
      </main>
    </div>
  );
}
