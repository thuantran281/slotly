import { DateTime } from 'luxon';

import { buildCalendarEvent } from '@/lib/ics';
import { absoluteUrl } from '@/lib/site-url';
import { businessZone } from '@/lib/timezone';
import { getBookingByToken } from '@/server/manage-booking';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const view = await getBookingByToken(token);
    const manageUrl = absoluteUrl(view.booking.managePath);

    const ics = buildCalendarEvent({
      uid: view.booking.id,
      startsAt: new Date(view.booking.startsAt),
      endsAt: new Date(view.booking.endsAt),
      summary: `${view.service.name} at ${view.business.name}`,
      description: [
        `Service: ${view.service.name}`,
        `Stylist: ${view.stylist.name}`,
        `Status: ${view.booking.status}`,
        '',
        'Manage or cancel this booking:',
        manageUrl,
      ].join('\n'),
      location: view.business.name,
      status: view.booking.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED',
    });

    const filename = `slotly-${DateTime.fromJSDate(
      new Date(view.booking.startsAt),
    )
      .setZone(businessZone(view.business.timezone))
      .toISODate()}.ics`;

    return new Response(ics, {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        ...noStoreHeaders({ private: true }),
      },
    });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:calendar',
      method: 'GET',
      path: '/api/public/bookings/[token]/calendar',
    });
  }
}
