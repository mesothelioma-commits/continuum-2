// Story dates and times as they are read. They carry no time zone ("2026-03-02T15:01:00"): 3:01 PM in the story is
// 3:01 PM on every device.
const read = (at: string) => new Date(`${at}Z`);
const as = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }); return (at: string) => f.format(read(at)).replace(/\u202f/g, ' '); };
/** "3:01 PM" */
export const timeOf = as({ hour: 'numeric', minute: '2-digit' });
/** "Mon, Mar 2" */
export const dateShort = as({ weekday: 'short', month: 'short', day: 'numeric' });
/** "Monday, March 2, 2026" */
export const dateLong = as({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
