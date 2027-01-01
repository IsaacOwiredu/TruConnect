const { reportingPeriod, getAnalytics } = require('../services/admin-analytics.service');
const { importOpenDisputes } = require('../services/dispute.service');

function csvRows(report) {
  const rows = [['Section', 'Metric', 'Period or item', 'Value']];
  const add = (section, metric, item, value) => rows.push([section, metric, item, value ?? '']);
  const range = report.period.start + ' to ' + report.period.end;
  for (const [key, value] of Object.entries(report.summary)) add('Summary', key, range, value);
  for (const [key, value] of Object.entries(report.bookingStatuses)) add('Booking status', key, range, value);
  for (const [key, value] of Object.entries(report.disputeStatuses)) add('Dispute status', key, range, value);
  for (const [key, value] of Object.entries(report.disputeDecisions)) add('Dispute decision', key, range, value);
  for (const point of report.series) for (const key of ['customers', 'workers', 'bookings']) add('Trend', key, point.period, point[key]);
  for (const service of report.services) add('Popular services', 'Bookings', service.name, service.count);
  for (const worker of report.workers) for (const key of ['total', 'completed', 'cancelled', 'disputed', 'completionRate', 'rating', 'ratingCount', 'responseHours']) add('Worker performance', key, worker.name + ' (' + worker._id + ')', worker[key]);
  return rows.map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n');
}
async function analytics(req, res) {
  const period = reportingPeriod(req.query);
  const unit = req.query.unit || (period?.days > 180 ? 'month' : period?.days > 45 ? 'week' : 'day');
  if (!period || !['day', 'week', 'month'].includes(unit) || (req.query.format && req.query.format !== 'csv')) {
    return res.status(400).json({ error: { code: 'INVALID_PERIOD', message: 'Choose a valid UTC date range of up to 366 days ending today or earlier.' } });
  }
  await importOpenDisputes();
  const report = await getAnalytics(period, unit);
  res.set('Cache-Control', 'no-store');
  if (req.query.format === 'csv') {
    res.attachment('truconnect-analytics-' + report.period.start + '-to-' + report.period.end + '.csv');
    return res.type('text/csv').send('\uFEFF' + csvRows(report));
  }
  return res.json({ data: report });
}
module.exports = { analytics };
