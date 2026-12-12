import SideMenu from "../components/sidemenu";
import Header from "../components/header";
import { useState, useEffect, useRef, useMemo } from "react";
import { SidebarProvider } from "../context/SidebarContext";
import { useRouter } from "next/router";
import { useSidebar } from "../context/SidebarContext";
import { useUserInfo } from "../context/UserInfoContext";
import Loader from "../loader/Loader";
import { Search, Filter, Plus, Package, Trash2, Pen } from "lucide-react";
import { PageHeader, KpiStrip, Toolbar, SearchInput, selectCls, primaryBtn, tableWrap, tableCls, theadCls, thCls, tbodyCls, tdCls, rowCls, Chip, IconBtn, EmptyRow } from "../components/ui/saas";

const PRIORITY_TONE = { High: "danger", Medium: "warn", Low: "neutral" };
const TASK_STATUS_TONE = { Completed: "success", Ongoing: "info", Postponed: "warn", Pending: "neutral" };
import Head from "next/head";
import useNotesTasks from "../hooks/useNotesTasks";
import { storage } from "../firebase";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { decryptToken } from "../utils/session";


// Helper to generate unique id
const generateId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2);

// 1. Add a custom Status Toggle component
function StatusToggle({ value, onChange }) {
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 w-full">
      {['Pending', 'Ongoing', 'Postponed', 'Completed'].map((status, idx) => (
        <button
          key={status}
          type="button"
          onClick={() => onChange(status)}
          className={`relative px-4 py-2 rounded-full font-semibold transition-all duration-300 focus:outline-none shadow text-sm sm:text-base
            ${value === status ? "bg-[var(--brand)] text-white shadow-lg" : "bg-gray-200 text-gray-700"}
            ${idx === 0 ? "ml-0" : "-ml-2"}
            w-full sm:w-auto mb-2 sm:mb-0
          `}
          style={{ zIndex: value === status ? 2 : 1, minWidth: '90px' }}
        >
          {status}
          {value === status && (
            <span className="absolute left-0 top-0 w-full h-full rounded-full border-2 border-[var(--brand)] animate-pulse" style={{ pointerEvents: 'none' }} />
          )}
        </button>
      ))}
    </div>
  );
}

// Add EditToggle component (slider style)
function EditToggle({ value, onChange }) {
  return (
    <div className="flex flex-col items-center" style={{ marginLeft: '-28px' }}>
      <div className="flex items-center">
        <button
          type="button"
          className={`relative w-14 h-8 flex items-center rounded-full transition-colors duration-300 focus:outline-none shadow ${value ? 'bg-green-500' : 'bg-red-500'}`}
          onClick={() => onChange(!value)}
          aria-label="Toggle Edit"
          style={{ transition: 'background 0.3s cubic-bezier(.4,2,.6,1)' }}
        >
          <span
            className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow-md transition-transform duration-300`}
            style={{ left: value ? 'calc(100% - 2rem)' : '0.25rem', transition: 'left 0.3s cubic-bezier(.4,2,.6,1)' }}
          />
        </button>
        <span className={`ml-3 text-sm font-bold ${value ? 'text-green-600' : 'text-red-600'}`}>{value ? 'ON' : 'OFF'}</span>
      </div>
      <span className={`mt-1 text-xs font-bold ${value ? 'text-green-600' : 'text-red-600'}`}>{value ? 'Edit is ON' : 'Edit is OFF'}</span>
    </div>
  );
}

function NotesTasksContent() {
  const router = useRouter();
  const { token } = router.query;
  const { ci, aid } = useMemo(() => decryptToken(token), [token]);
  // All hooks must be called before any conditional returns
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { isOpen, isMobile, isHydrated } = useSidebar();
  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(72); // Default to 72px (typical header height)
  const { user, loading, error } = useUserInfo();
  const [notification, setNotification] = useState({
    show: false,
    message: "",
  });
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [newTask, setNewTask] = useState({
    task: "",
    description: "",
    priority: "Low",
    dueDate: "",
    assignee: "",
    tags: "",
    estimatedTime: "",
    attachment: null,
  });
  const [customQA, setCustomQA] = useState([{ question: "", answer: "" }]);
  const [showUpdateTaskModal, setShowUpdateTaskModal] = useState(false);
  const [editTaskId, setEditTaskId] = useState(null);
  const [editTask, setEditTask] = useState({
    id: "",
    task: "",
    description: "",
    priority: "Low",
    dueDate: "",
    completed: false,
  });
  // Add state for task detail modal
  const [showTaskDetailModal, setShowTaskDetailModal] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  // State for delete confirmation
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteTaskId, setDeleteTaskId] = useState(null);
  // Add state for edit mode in the modal
  const [editMode, setEditMode] = useState(false);

  // Remove local tasks state, use Firestore
  const { tasks, loading: tasksLoading, addTask, deleteTask: firestoreDeleteTask, updateTask: firestoreUpdateTask } = useNotesTasks(ci, aid);

  // Add Task handler (Firestore)
  const handleAddTask = async (e) => {
    e.preventDefault();
    if (!newTask.task.trim() || !newTask.description.trim() || !newTask.dueDate)
      return;
    await addTask({
      task: newTask.task.trim(),
      description: newTask.description.trim(),
      priority: newTask.priority,
      dueDate: newTask.dueDate,
      assignee: newTask.assignee,
      tags: newTask.tags,
      estimatedTime: newTask.estimatedTime,
      attachment: null, // Add file upload logic if needed
      completed: false,
      customQA,
    });
    setShowAddTaskModal(false);
    setNewTask({ task: "", description: "", priority: "Low", dueDate: "" });
    setCustomQA([{ question: "", answer: "" }]);
  };

  // Delete Task handler (Firestore)
  const handleDeleteTask = async (id) => {
    await firestoreDeleteTask(id);
    setShowDeleteConfirm(false);
    setDeleteTaskId(null);
  };

  // Open update modal with selected task by id (Firestore)
  const handleOpenUpdateTask = (id) => {
    const t = tasks.find((task) => task.id === id);
    if (!t) return;
    setEditTaskId(id);
    setEditTask({
      id: t.id,
      task: t.task,
      description: t.description,
      priority: t.priority,
      dueDate: t.dueDate,
      completed: typeof t.completed === "boolean" ? t.completed : false,
    });
    setShowUpdateTaskModal(true);
  };

  // Update task handler by id (Firestore)
  const handleUpdateTask = async (e) => {
    e.preventDefault();
    if (
      !editTask.task.trim() ||
      !editTask.description.trim() ||
      !editTask.dueDate
    )
      return;
    await firestoreUpdateTask(editTaskId, {
      task: editTask.task.trim(),
      description: editTask.description.trim(),
      priority: editTask.priority,
      dueDate: editTask.dueDate,
      completed: !!editTask.completed,
    });
    setShowUpdateTaskModal(false);
    setEditTaskId(null);
    setEditTask({
      id: "",
      task: "",
      description: "",
      priority: "Low",
      dueDate: "",
      completed: false,
    });
  };

  // State for filter and search
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");

  // Add status options
  const statusOptions = ["Pending", "Ongoing", "Postponed", "Completed"];

  // Filtered tasks based on priority and search
  const filteredTasks = tasks.filter((task) => {
    // Priority filter
    const priorityMatch =
      priorityFilter === "All" ||
      task.priority.toLowerCase() === priorityFilter.toLowerCase();

    // Search filter - case insensitive and trimmed
    const trimmedQuery = searchQuery.trim().toLowerCase();
    const taskNameMatch =
      trimmedQuery === "" || task.task.toLowerCase().includes(trimmedQuery);

    return priorityMatch && taskNameMatch;
  });

  useEffect(() => {
    if (router.isReady && (!ci || !aid)) {
      router.replace("/auth/login");
    }
  }, [router.isReady, ci, aid]);

  useEffect(() => {
    if (error) {
      setNotification({
        show: true,
        message: `Error loading user info: ${error}`,
      });
      const timer = setTimeout(
        () => setNotification({ show: false, message: "" }),
        2000
      );
      return () => clearTimeout(timer);
    }
  }, [error]);

  // Helper for today's date in yyyy-mm-dd
  const getToday = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  };

  // Responsive marginLeft for content (matches header)
  const getContentMarginLeft = () => {
    if (!isHydrated) {
      return 232; // Default to expanded sidebar during SSR
    }
    if (isMobile) {
      return 0;
    }
    return isOpen ? 232 : 64;
  };

  // Dynamically set main content top padding to header height
  useEffect(() => {
    function updateHeaderHeight() {
      if (headerRef.current) {
        setHeaderHeight(headerRef.current.offsetHeight);
      }
    }
    updateHeaderHeight();
    window.addEventListener("resize", updateHeaderHeight);
    return () => window.removeEventListener("resize", updateHeaderHeight);
  }, []);

  // Hamburger handler for mobile
  const handleMobileSidebarToggle = () => setMobileSidebarOpen((v) => !v);
  const handleMobileSidebarClose = () => setMobileSidebarOpen(false);

  // Ensure mobile sidebar is closed by default when switching to mobile view
  useEffect(() => {
    function handleResize() {
      if (window.innerWidth < 640) {
        setMobileSidebarOpen(false);
      }
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Conditional returns after all hooks
  if (!ci || !aid) return null;
  if ((loading && !user) || tasksLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen w-full">
        <Loader />
      </div>
    );
  }

  const handleCustomQAChange = (idx, field, value) => {
    setCustomQA((prev) => {
      const updated = [...prev];
      updated[idx][field] = value;
      return updated;
    });
  };
  const addCustomQA = () => {
    setCustomQA((prev) => [...prev, { question: "", answer: "" }]);
  };

  return (
    <>
      <Head>
        <style>{`html,body{background-color:#f7f8fa !important;}`}</style>
      </Head>
      {notification.show && (
        <div className="fixed top-8 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300">
          <div className="bg-red-600 px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium text-white flex items-center gap-2 animate-slideDown">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
              className="w-6 h-6 text-white"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
            {notification.message}
          </div>
        </div>
      )}
      {/* Add Task Modal */}
      {showAddTaskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/10 backdrop-blur">
          <div className="relative w-full max-w-xl mx-auto bg-white rounded-xl shadow-2xl p-6 overflow-y-auto max-h-[90vh] border-2 border-green-500">
            <button
              className="text-base font-semibold text-gray-900 absolute top-3 right-3 hover:text-black"
              onClick={() => setShowAddTaskModal(false)}
              aria-label="Close"
            >
              &times;
            </button>
            <div className="flex flex-col items-center mb-2">
          
              <h2 className="text-xl font-semibold text-gray-900 mb-1">Add New Task</h2>
            </div>
            <form className="flex flex-col gap-4" onSubmit={handleAddTask}>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Task
                </label>
                <input
                  type="text"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                  value={newTask.task}
                  placeholder="Enter task...."
                  onChange={(e) => setNewTask({ ...newTask, task: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Description
                </label>
                <textarea
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                  value={newTask.description}
                  placeholder="Enter description...."
                  onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                  rows={3}
                  required
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Assignee</label>
                  <input
                    type="text"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                    value={newTask.assignee}
                    onChange={(e) => setNewTask({ ...newTask, assignee: e.target.value })}
                    placeholder="Assignee"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Tags</label>
                  <input
                    type="text"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                    value={newTask.tags}
                    onChange={(e) => setNewTask({ ...newTask, tags: e.target.value })}
                    placeholder="Tags (comma separated)"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Estimated Time</label>
                  <input
                    type="text"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                    value={newTask.estimatedTime}
                    onChange={(e) => setNewTask({ ...newTask, estimatedTime: e.target.value })}
                    placeholder="e.g. 2h 30m"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Priority</label>
                <select
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black bg-white"
                  value={newTask.priority}
                  onChange={(e) => setNewTask({ ...newTask, priority: e.target.value })}
                  required
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Due Date</label>
                <input
                  type="date"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                  value={newTask.dueDate}
                  min={getToday()}
                  onChange={(e) => setNewTask({ ...newTask, dueDate: e.target.value })}
                  required
                />
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-2">Custom Questions & Answers</h3>
                {customQA.map((qa, idx) => (
                  <div key={idx} className="flex flex-col md:flex-row gap-2 mb-2">
                    <input
                      type="text"
                      placeholder="Question"
                      value={qa.question}
                      onChange={e => handleCustomQAChange(idx, "question", e.target.value)}
                      className="flex-1 border rounded px-3 py-2 placeholder-gray-500 text-gray-800"
                    />
                    <input
                      type="text"
                      placeholder="Answer"
                      value={qa.answer}
                      onChange={e => handleCustomQAChange(idx, "answer", e.target.value)}
                      className="flex-1 border rounded px-3 py-2 placeholder-gray-500 text-gray-800"
                    />
                  </div>
                ))}
                <button type="button" onClick={addCustomQA} className="mt-2 px-4 py-2 bg-green-200 text-green-700 rounded hover:bg-green-200">+ Add Custom Q&A</button>
              </div>
              <button
                type="submit"
                className="bg-[var(--brand-strong)] hover:bg-[var(--brand)] text-white font-semibold rounded-lg px-4 py-2 mt-2 transition-colors duration-200"
              >
                Add Task
              </button>
            </form>
          </div>
        </div>
      )}
      {/* Update Task Modal */}
      {showUpdateTaskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/10 backdrop-blur">
          <div className="relative w-full max-w-xl mx-auto bg-white rounded-xl shadow-2xl p-6 overflow-y-auto max-h-[90vh] border-2 border-green-500">
            <button
              className="text-base font-semibold text-gray-900 absolute top-3 right-3 hover:text-black"
              onClick={() => {
                setShowUpdateTaskModal(false);
                setEditTaskId(null);
              }}
              aria-label="Close"
            >
              &times;
            </button>
            <h2 className="text-xl font-bold mb-4 text-black">Update Task</h2>
            <form className="flex flex-col gap-4" onSubmit={handleUpdateTask}>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="completed"
                  checked={!!editTask.completed}
                  onChange={(e) =>
                    setEditTask({ ...editTask, completed: e.target.checked })
                  }
                />
                <label
                  htmlFor="completed"
                  className="text-sm font-semibold text-gray-700"
                >
                  Completed
                </label>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Task
                </label>
                <input
                  type="text"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black disabled:bg-gray-100 disabled:cursor-not-allowed"
                  value={editTask.task}
                  onChange={(e) =>
                    setEditTask({ ...editTask, task: e.target.value })
                  }
                  disabled={!!editTask.completed}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Description
                </label>
                <textarea
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black disabled:bg-gray-100 disabled:cursor-not-allowed"
                  value={editTask.description}
                  onChange={(e) =>
                    setEditTask({ ...editTask, description: e.target.value })
                  }
                  rows={3}
                  disabled={!!editTask.completed}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Priority
                </label>
                <select
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black bg-white disabled:bg-gray-100 disabled:cursor-not-allowed"
                  value={editTask.priority}
                  onChange={(e) =>
                    setEditTask({ ...editTask, priority: e.target.value })
                  }
                  disabled={!!editTask.completed}
                  required
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black disabled:bg-gray-100 disabled:cursor-not-allowed"
                  value={editTask.dueDate}
                  min={getToday()}
                  onChange={(e) =>
                    setEditTask({ ...editTask, dueDate: e.target.value })
                  }
                  disabled={!!editTask.completed}
                  required
                />
              </div>
              <button
                type="submit"
                className="bg-[var(--brand)] hover:bg-[var(--brand-strong)] text-white font-semibold rounded-lg px-4 py-2 mt-2 transition-colors duration-200"
              >
                Update Task
              </button>
            </form>
          </div>
        </div>
      )}
      {/* Task Detail Modal (Editable) */}
      {showTaskDetailModal && selectedTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/10 backdrop-blur">
          <div className="relative w-full max-w-xl mx-auto bg-white rounded-xl shadow-2xl p-6 overflow-y-auto max-h-[90vh] border-2 border-green-500">
            <button
              className="absolute top-1 right-3 text-gray-400 hover:text-black text-4xl"
              onClick={() => { setShowTaskDetailModal(false); setEditMode(false); }}
              aria-label="Close"
            >
              &times;
            </button>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-gray-900">Task Details</h2>
              <EditToggle value={editMode} onChange={setEditMode} />
            </div>
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                // Create a shallow copy and remove 'id' property
                const { id, ...updateData } = selectedTask;
                await firestoreUpdateTask(selectedTask.id, updateData);
                setShowTaskDetailModal(false);
                setEditMode(false);
              }}
            >
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Task</label>
                <input
                  type="text"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                  value={selectedTask.task || ""}
                  onChange={e => setSelectedTask({ ...selectedTask, task: e.target.value })}
                  required
                  disabled={!editMode}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Description</label>
                <textarea
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                  value={selectedTask.description || ""}
                  onChange={e => setSelectedTask({ ...selectedTask, description: e.target.value })}
                  rows={3}
                  required
                  disabled={!editMode}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Assignee</label>
                  <input
                    type="text"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                    value={selectedTask.assignee || ""}
                    onChange={e => setSelectedTask({ ...selectedTask, assignee: e.target.value })}
                    placeholder="Assignee"
                    disabled={!editMode}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Tags</label>
                  <input
                    type="text"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                    value={selectedTask.tags || ""}
                    onChange={e => setSelectedTask({ ...selectedTask, tags: e.target.value })}
                    placeholder="Tags (comma separated)"
                    disabled={!editMode}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Estimated Time</label>
                  <input
                    type="text"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                    value={selectedTask.estimatedTime || ""}
                    onChange={e => setSelectedTask({ ...selectedTask, estimatedTime: e.target.value })}
                    placeholder="e.g. 2h 30m"
                    disabled={!editMode}
                  />
                </div>
                {/* Display image if present */}
                {selectedTask.attachment && (
                  <div className="mb-2 col-span-2">
                    <img src={selectedTask.attachment} alt="Attachment" className="max-h-32 rounded-lg border mb-2" />
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Priority</label>
                <select
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black bg-white"
                  value={selectedTask.priority || "Low"}
                  onChange={e => setSelectedTask({ ...selectedTask, priority: e.target.value })}
                  required
                  disabled={!editMode}
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Due Date</label>
                <input
                  type="date"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--brand)] text-black"
                  value={selectedTask.dueDate || ""}
                  min={getToday()}
                  onChange={e => setSelectedTask({ ...selectedTask, dueDate: e.target.value })}
                  required
                  disabled={!editMode}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Status</label>
                <StatusToggle
                  value={selectedTask.status || "Pending"}
                  onChange={status => editMode && setSelectedTask({ ...selectedTask, status })}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Custom Q&A</label>
                {(selectedTask.customQA || []).map((qa, idx) => (
                  <div key={idx} className="flex flex-col md:flex-row gap-2 mb-2">
                    <input
                      type="text"
                      placeholder="Question"
                      value={qa.question}
                      onChange={e => {
                        if (!editMode) return;
                        const updatedQA = [...selectedTask.customQA];
                        updatedQA[idx].question = e.target.value;
                        setSelectedTask({ ...selectedTask, customQA: updatedQA });
                      }}
                      className="flex-1 border rounded px-3 py-2 placeholder-gray-500 text-gray-800"
                      disabled={!editMode}
                    />
                    <input
                      type="text"
                      placeholder="Answer"
                      value={qa.answer}
                      onChange={e => {
                        if (!editMode) return;
                        const updatedQA = [...selectedTask.customQA];
                        updatedQA[idx].answer = e.target.value;
                        setSelectedTask({ ...selectedTask, customQA: updatedQA });
                      }}
                      className="flex-1 border rounded px-3 py-2 placeholder-gray-500 text-gray-800"
                      disabled={!editMode}
                    />
                  </div>
                ))}
                {editMode && (
                  <button
                    type="button"
                    onClick={() => setSelectedTask({ ...selectedTask, customQA: [...(selectedTask.customQA || []), { question: "", answer: "" }] })}
                    className="mt-2 px-4 py-2 bg-green-100 text-green-700 rounded hover:bg-green-200"
                  >
                    + Add Custom Q&A
                  </button>
                )}
              </div>
              {editMode && (
                <div className="flex gap-2 mt-6 justify-end">
                  <button
                    type="button"
                    className="bg-red-500 hover:bg-red-700 text-white font-semibold rounded-lg px-4 py-2 transition-colors duration-200"
                    onClick={async () => {
                      await firestoreDeleteTask(selectedTask.id);
                      setShowTaskDetailModal(false);
                      setEditMode(false);
                    }}
                  >
                    Delete Task
                  </button>
                  <button
                    type="submit"
                    className="bg-[var(--brand)] hover:bg-[var(--brand-strong)] text-white font-semibold rounded-lg px-4 py-2 transition-colors duration-200"
                  >
                    Save Changes
                  </button>
                  <button
                    type="button"
                    className="bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold rounded-lg px-4 py-2 transition-colors duration-200"
                    onClick={() => { setShowTaskDetailModal(false); setEditMode(false); }}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full">
            <h2 className="text-lg font-bold mb-4 text-red-600 flex items-center gap-2">
              <Trash2 className="w-6 h-6 text-red-600" />
              Confirm Delete
            </h2>
            <p className="mb-6 text-gray-700">
              Are you sure you want to delete this task? This action
              cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                className="px-4 py-2 rounded bg-gray-200 hover:bg-gray-300 text-gray-700 font-semibold"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteTaskId(null);
                }}
              >
                Cancel
              </button>
              <button
                className="px-4 py-2 rounded bg-red-600 hover:bg-red-700 text-white font-semibold"
                onClick={() => handleDeleteTask(deleteTaskId)}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="bg-[#f7f8fa] min-h-screen flex relative">
        {/* Sidebar for desktop */}
        <div
          className="hidden sm:block fixed top-0 left-0 h-full z-40"
          style={{ width: 232 }}
        >
          <SideMenu />
        </div>
        {/* Sidebar for mobile (full screen overlay) */}
        {mobileSidebarOpen && (
          <div className="sm:hidden fixed inset-0 z-50 bg-white">
            <button
              className="absolute top-4 right-4 z-60 text-3xl text-gray-500"
              aria-label="Close sidebar"
              onClick={handleMobileSidebarClose}
            >
              &times;
            </button>
            <SideMenu mobileOverlay={true} />
          </div>
        )}
        {/* Main content area */}
        <div
          className="flex-1 min-w-0 flex flex-col min-h-screen transition-all duration-300"
          style={{ marginLeft: getContentMarginLeft() }}
        >
          {/* Header */}
          <Header
            ref={headerRef}
            onMobileSidebarToggle={handleMobileSidebarToggle}
            mobileSidebarOpen={mobileSidebarOpen}
            username={user?.name || "admin"}
            companyName={user?.company || "company name"}
          />
          <main
            className="transition-all duration-300 px-4 sm:px-8 pb-10"
            style={{
              marginLeft: 0,
              paddingTop: Math.max(headerHeight, 56) + 12,
            }}
          >
            <div className="mx-auto max-w-6xl">
              <PageHeader
                title="Notes and tasks"
                subtitle="Your own to-do list: notes, links and deadlines"
                actions={
                  <button className={primaryBtn} aria-label="Add Task" onClick={() => setShowAddTaskModal(true)}>
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
                    Add task
                  </button>
                }
              />
              <KpiStrip
                items={[
                  { label: 'Total tasks', value: tasks.length },
                  { label: 'High priority', value: tasks.filter((t) => t.priority === 'High').length, tone: tasks.some((t) => t.priority === 'High') ? 'danger' : undefined },
                  { label: 'Medium priority', value: tasks.filter((t) => t.priority === 'Medium').length, tone: tasks.some((t) => t.priority === 'Medium') ? 'warn' : undefined },
                  { label: 'Low priority', value: tasks.filter((t) => t.priority === 'Low').length },
                ]}
              />
              <Toolbar>
                <SearchInput placeholder="Search tasks" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                <select className={selectCls} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Priority">
                  <option value="All">All priorities</option>
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </Toolbar>

              <div className={tableWrap}>
                <div className="hidden overflow-x-auto sm:block">
                  <table className={tableCls}>
                    <thead className={theadCls}>
                      <tr>
                        <th className={`${thCls} w-12`}>#</th>
                        <th className={thCls}>Task</th>
                        <th className={thCls}>Description</th>
                        <th className={thCls}>Priority</th>
                        <th className={thCls}>Status</th>
                        <th className={thCls}>Due</th>
                        <th className={`${thCls} text-right`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className={tbodyCls}>
                      {filteredTasks.length === 0 ? (
                        <EmptyRow colSpan={7}>No tasks found.</EmptyRow>
                      ) : filteredTasks.map((task, idx) => {
                        const overdue = task.dueDate && task.status !== 'Completed' && task.dueDate < new Date().toISOString().slice(0, 10);
                        return (
                          <tr key={task.id} className={`${rowCls} cursor-pointer`} onClick={() => { setSelectedTask(task); setShowTaskDetailModal(true); }}>
                            <td className={`${tdCls} text-gray-400 tabular-nums`}>{idx + 1}</td>
                            <td className={`${tdCls} max-w-[220px] truncate font-medium text-gray-900`}>{task.task}</td>
                            <td className={`${tdCls} max-w-[360px] truncate text-gray-500`} title={task.description || ''}>{task.description || '—'}</td>
                            <td className={tdCls}><Chip tone={PRIORITY_TONE[task.priority] || 'neutral'}>{task.priority || '—'}</Chip></td>
                            <td className={tdCls}><Chip tone={TASK_STATUS_TONE[task.status || 'Pending'] || 'neutral'}>{task.status || 'Pending'}</Chip></td>
                            <td className={`${tdCls} tabular-nums ${overdue ? 'font-medium text-red-600' : 'text-gray-500'}`}>{task.dueDate || '—'}</td>
                            <td className={`${tdCls} text-right`} onClick={(e) => e.stopPropagation()}>
                              <IconBtn title="Update task" onClick={() => { setSelectedTask(task); setShowTaskDetailModal(true); }}><Pen /></IconBtn>
                              <IconBtn danger title="Delete task" onClick={() => { setDeleteTaskId(task.id); setShowDeleteConfirm(true); }}><Trash2 /></IconBtn>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {/* Mobile list */}
                <div className="divide-y divide-gray-100 sm:hidden">
                  {filteredTasks.length === 0 ? (
                    <div className="py-10 text-center text-sm text-gray-400">No tasks found.</div>
                  ) : filteredTasks.map((task) => (
                    <div key={task.id} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-gray-50" onClick={() => { setSelectedTask(task); setShowTaskDetailModal(true); }}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-gray-900">{task.task}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500">
                          <Chip tone={PRIORITY_TONE[task.priority] || 'neutral'}>{task.priority || '—'}</Chip>
                          <Chip tone={TASK_STATUS_TONE[task.status || 'Pending'] || 'neutral'}>{task.status || 'Pending'}</Chip>
                          {task.dueDate && <span>Due {task.dueDate}</span>}
                        </div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <IconBtn danger title="Delete task" onClick={() => { setDeleteTaskId(task.id); setShowDeleteConfirm(true); }}><Trash2 /></IconBtn>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </>
  );
}

export default NotesTasksContent;
