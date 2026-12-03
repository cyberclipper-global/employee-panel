// GET -> the signed-in employee's tasks, read from the main database (where
// the admin panel saves them). Also repairs the copy in the employee project.
import { secureRoute } from '@/lib/server/secure';
import { myTasks } from '@/lib/server/myTasks';

async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const { companyId, employeeId } = req.auth;
  return res.status(200).json(await myTasks(companyId, employeeId));
}

export default secureRoute(handler, { auth: 'employee' });
