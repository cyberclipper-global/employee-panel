// Tasks assigned to an employee. The admin panel saves them in the main
// (admin) database under users/{cid}/employee_tasks/{eid}/{pending,
// completed,reported}_tasks; that is the source of truth. The employee
// project keeps a copy under users/{cid}/employees/{eid}/tasks/task-data/...
// which used to be the only thing My Tasks read, so a task whose copy failed
// never appeared. My Tasks now reads the source and repairs the copy.
import { getCrmDb } from '../crm/firestore';
import { getEmployeeDb } from './employeeProject';

export const TASK_LISTS = { pending_tasks: 'pending', completed_tasks: 'completed', reported_tasks: 'reported' };
const FIELDS = ['taskName', 'description', 'status', 'links', 'assignedBy', 'assignedById', 'assignedByRole', 'assignedAt', 'movedAt', 'dueDate', 'priority', 'category', 'notes',
  'submissionLinks', 'submittedAt', 'completedAt', 'dataCenter'];

const iso = (v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);

// Only the fields the employee needs, with dates as text.
export function cleanTask(id, data, list) {
  const t = { id };
  for (const f of FIELDS) if (data[f] !== undefined) t[f] = iso(data[f]);
  t.status = data.status && list === 'pending_tasks' ? data.status : TASK_LISTS[list];
  if (!t.taskName) t.taskName = data.title || 'Task';
  return t;
}

export async function adminTasks(companyId, employeeId) {
  const base = getCrmDb().collection('users').doc(companyId).collection('employee_tasks').doc(employeeId);
  const out = {};
  await Promise.all(Object.keys(TASK_LISTS).map(async (list) => {
    const snap = await base.collection(list).limit(500).get();
    out[list] = snap.docs.map((d) => cleanTask(d.id, d.data(), list));
  }));
  return out;
}

// Makes the employee-project copy match the source (adds, updates and removes).
export async function mirrorTasks(companyId, employeeId, lists, db = getEmployeeDb()) {
  const base = db.collection('users').doc(companyId).collection('employees').doc(employeeId).collection('tasks').doc('task-data');
  await base.set({ lastSyncedAt: new Date().toISOString(), syncedFrom: 'admin-panel' }, { merge: true });
  for (const list of Object.keys(TASK_LISTS)) {
    const want = new Map((lists[list] || []).map((t) => [t.id, t]));
    const have = await base.collection(list).get();
    const ops = [];
    for (const d of have.docs) if (!want.has(d.id)) ops.push((b) => b.delete(d.ref));
    for (const [id, t] of want) { const { id: _drop, ...data } = t; ops.push((b) => b.set(base.collection(list).doc(id), { ...data, syncedAt: new Date().toISOString() }, { merge: true })); }
    for (let i = 0; i < ops.length; i += 400) {
      const batch = db.batch();
      ops.slice(i, i + 400).forEach((op) => op(batch));
      await batch.commit();
    }
  }
}

export async function myTasks(companyId, employeeId) {
  const lists = await adminTasks(companyId, employeeId);
  let copy = 'ok';
  try {
    await mirrorTasks(companyId, employeeId, lists);
  } catch (err) {
    copy = err?.message || 'failed';
    console.warn('[my-tasks] employee project copy failed:', copy.slice(0, 160));
  }
  const tasks = [...lists.pending_tasks, ...lists.reported_tasks, ...lists.completed_tasks]
    .sort((a, b) => String(b.assignedAt || '').localeCompare(String(a.assignedAt || '')));
  return { tasks, copy };
}
