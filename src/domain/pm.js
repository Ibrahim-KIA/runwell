'use strict';
const { addDays, diffDays } = require('./dates');

// Preventive maintenance plans are calendar based: every N days from the last
// time the work was done (or from the plan's start day).
function nextDue(plan) {
  const base = plan.lastDone || plan.startDate;
  if (!base) return null;
  return plan.lastDone ? addDays(plan.lastDone, plan.intervalDays) : plan.startDate;
}

function planStatus(plan, today, openOrder) {
  const due = nextDue(plan);
  if (plan.active === false) return { due, state: 'paused', daysLeft: null };
  if (!due) return { due: null, state: 'unscheduled', daysLeft: null };
  const daysLeft = diffDays(due, today);
  let state = 'scheduled';
  if (openOrder) state = daysLeft < 0 ? 'overdue-open' : 'open';
  else if (daysLeft < 0) state = 'overdue';
  else if (daysLeft <= (plan.leadDays ?? 3)) state = 'due-soon';
  return { due, state, daysLeft };
}

// Which plans need a work order raised now: due within lead time and no open
// preventive work order already exists for that plan.
function plansToRaise(plans, openOrdersByPlan, today) {
  return plans.filter((p) => {
    if (p.active === false) return false;
    if (openOrdersByPlan[p.id]) return false;
    const due = nextDue(p);
    if (!due) return false;
    return diffDays(due, today) <= (p.leadDays ?? 3);
  });
}

module.exports = { nextDue, planStatus, plansToRaise };
