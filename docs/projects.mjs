import { advance, change, initialState } from "./timer.mjs";

export const quickId = "quick";
const quickName = "Работа без проекта";

function restoreTimer(state) {
  if (state.timer.mode !== "ready") return state;
  return { ...state, timer: { phase: state.timer.phase, mode: "idle" } };
}

export function loadWorkspace(stored) {
  if (stored?.workspace) {
    const { workspace } = stored;
    return {
      ...workspace,
      projects: workspace.projects.map((project) => ({
        ...project,
        name: project.id === quickId ? quickName : project.name,
        state: restoreTimer(project.state)
      }))
    };
  }
  const { completedProjects: archive, ...state } = stored?.state ?? initialState();
  return { activeId: quickId, projects: [{ id: quickId, name: quickName, state: restoreTimer(state) }], archive };
}

export function activeState(workspace) {
  const { state } = workspace.projects.find(({ id }) => id === workspace.activeId);
  return { ...state, completedProjects: workspace.archive };
}

export function updateActive(workspace, next) {
  const { completedProjects: archive, ...state } = next;
  const projects = workspace.projects.map((project) =>
    project.id === workspace.activeId ? { ...project, state } : project
  );
  return { ...workspace, projects, archive };
}

export function selectProject(workspace, id, now) {
  if (id === workspace.activeId || !workspace.projects.some((project) => project.id === id)) return workspace;
  const current = advance(activeState(workspace), now);
  const paused = change(current, "project-switch", now);
  return { ...updateActive(workspace, paused), activeId: id };
}

export function addProject(workspace, id, name, now) {
  const { completedProjects, ...state } = initialState();
  return selectProject({ ...workspace, projects: [...workspace.projects, { id, name, state }] }, id, now);
}

export function renameProject(workspace, id, name) {
  if (id === quickId) return workspace;
  return {
    ...workspace,
    projects: workspace.projects.map((project) => project.id === id ? { ...project, name } : project)
  };
}

export function finishProject(workspace, now) {
  const active = workspace.projects.find(({ id }) => id === workspace.activeId);
  const current = advance(activeState(workspace), now);
  if (!current.projectOpen && active.id === quickId) return workspace;
  const next = change({ ...current, projectOpen: true }, "project", now);
  const archive = next.completedProjects;
  if (active.id === quickId) return updateActive(workspace, next);
  return {
    activeId: quickId,
    projects: workspace.projects.filter(({ id }) => id !== active.id),
    archive: [...archive.slice(0, -1), { ...archive.at(-1), id: active.id, name: active.name }]
  };
}
