import { TicketActivityRecord, TicketRecord } from '../types';
import { STATUS_LABELS, hiretrackStatusLabel } from './TicketList';

interface TicketActivityPanelProps {
  ticket: TicketRecord | null;
  items: TicketActivityRecord[];
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('ru-RU');
}

export function TicketActivityPanel({ ticket, items }: TicketActivityPanelProps) {
  if (!ticket) {
    return <div className="empty-panel">Выберите заявку, чтобы увидеть историю.</div>;
  }

  return (
    <div className="activity-panel">
      <div className="activity-header">
        <h2>{ticket.ticketNumber}</h2>
        <div className="activity-subtitle">
          {ticket.equipmentName} · {ticket.serialNumber}
        </div>
      </div>

      <dl className="ticket-summary">
        <dt>Статус</dt>
        <dd>{STATUS_LABELS[ticket.status] || ticket.status}</dd>
        <dt>HireTrack</dt>
        <dd>{hiretrackStatusLabel(ticket)}</dd>
        {ticket.hiretrackJobRef || ticket.hiretrackEqlistName ? (
          <>
            <dt>Проект</dt>
            <dd>{[ticket.hiretrackJobRef, ticket.hiretrackEqlistName].filter(Boolean).join(' / ')}</dd>
          </>
        ) : null}
        <dt>Сообщил</dt>
        <dd>{ticket.createdBy}</dd>
        <dt>Неисправность</dt>
        <dd>{ticket.faultDescription}</dd>
      </dl>

      {ticket.syncHiretrackError ? (
        <div className="detail-warning">
          <strong>Ошибка HireTrack:</strong> {ticket.syncHiretrackError}
        </div>
      ) : null}

      <div className="activity-list">
        {items.length === 0 ? (
          <div className="empty-panel">Записей пока нет.</div>
        ) : (
          items.map((item) => (
            <div key={item.id} className="activity-item">
              <div className="activity-meta">
                <span>{item.type}</span>
                <span>{formatDate(item.createdAt)}</span>
              </div>
              <div>{item.message}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
