import { TicketRecord, TicketStatus } from '../types';

interface TicketListProps {
  items: TicketRecord[];
  selectedTicketId: string | null;
  onSelect: (ticketId: string) => void;
}

export const STATUS_LABELS: Record<TicketStatus, string> = {
  received: 'Принято',
  diagnosing: 'Диагностика',
  waiting_parts: 'Ждёт запчасти',
  in_repair: 'В ремонте',
  ready: 'Готово',
  handed_over: 'Выдано',
  cancelled: 'Отменено',
};

function formatDate(value: string) {
  return new Date(value).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function syncClass(state: TicketRecord['syncHiretrackState']) {
  if (state === 'ok') {
    return 'sync sync-ok';
  }
  if (state === 'error') {
    return 'sync sync-error';
  }
  return 'sync sync-pending';
}

export function hiretrackStatusLabel(ticket: TicketRecord) {
  if (ticket.syncHiretrackState === 'ok' && ticket.hiretrackTicketId) {
    return `Logged Fault №${ticket.hiretrackTicketId}`;
  }
  if (ticket.syncHiretrackState === 'error') {
    return 'Ошибка';
  }
  if (ticket.syncHiretrackState === 'disabled') {
    return 'Выкл.';
  }
  return 'Ожидает';
}

export function TicketList({ items, selectedTicketId, onSelect }: TicketListProps) {
  if (items.length === 0) {
    return <div className="empty-panel">Заявок пока нет.</div>;
  }

  return (
    <div className="table-wrap">
      <table className="tickets-table">
        <thead>
          <tr>
            <th>Заявка</th>
            <th>Статус</th>
            <th>Оборудование</th>
            <th>Создана</th>
            <th>Сообщил</th>
            <th>HireTrack</th>
          </tr>
        </thead>
        <tbody>
          {items.map((ticket) => (
            <tr
              key={ticket.id}
              className={ticket.id === selectedTicketId ? 'is-selected' : undefined}
              onClick={() => onSelect(ticket.id)}
            >
              <td data-label="Заявка" className="cell-number">
                <span className="ticket-number">{ticket.ticketNumber}</span>
              </td>
              <td data-label="Статус" className="cell-status">{STATUS_LABELS[ticket.status] || ticket.status}</td>
              <td data-label="Оборудование" className="cell-equipment">
                <div>{ticket.equipmentName}</div>
                <div className="ticket-sub">{ticket.serialNumber}</div>
              </td>
              <td data-label="Создана" className="cell-date">{formatDate(ticket.receivedAt)}</td>
              <td data-label="Сообщил" className="cell-by">{ticket.createdBy}</td>
              <td data-label="HireTrack" className="cell-ht">
                <span className={syncClass(ticket.syncHiretrackState)}>{hiretrackStatusLabel(ticket)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
