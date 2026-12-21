"use client";

import { useState } from "react";
import { TASK_COLUMN_MESSAGES } from "@/lib/admin/taskColumns";
import { TASK_MOVE_MESSAGES } from "@/lib/admin/taskMove";
import { NO_FILTERS } from "@/lib/admin/taskFilter";
import { SPRINT_MESSAGES } from "@/lib/admin/taskSprints";
import { buttonProps, ErrorMessage, Notice } from "./formParts";
import BoardColumn from "./BoardColumn";
import BoardDnd from "./BoardDnd";
import BurndownPanel from "./BurndownPanel";
import FormWindow from "./FormWindow";
import NameForm from "./NameForm";
import SprintPanel from "./SprintPanel";
import TagManager from "./TagManager";
import TaskFilters from "./TaskFilters";
import { useTaskBoard } from "./useTaskBoard";
import styles from "./taskBoard.module.css";

export default function TaskBoard(props: {
  onOpenNote: (id: string) => void;
  onOpenPost: (slug: string) => void;
  openTaskId?: string | null;
}): React.JSX.Element {
  const board = useTaskBoard(props.openTaskId ?? null);
  const { columns, busy, open, start, sprint, failed } = board;
  const [addDirty, setAddDirty] = useState(false);

  if (columns === null && !board.loadFailed) {
    // The board section appears only once the first read has settled, so what is on it is always true.
    return (
      <p role="status" className={styles.note}>
        {TASK_COLUMN_MESSAGES.loading}
      </p>
    );
  }

  const burndown = sprint.burndown;
  return (
    <section aria-label="Tasks board" className={styles.board}>
      <h2 className={styles.heading}>Tasks</h2>
      {board.loadFailed ? <Notice kind="alert" text={TASK_COLUMN_MESSAGES.loadFailed} /> : null}
      {columns !== null ? (
        <>
          {board.notice !== null ? <Notice kind={board.notice.kind} text={board.notice.text} /> : null}
          {failed.move ? (
            <ErrorMessage text={TASK_MOVE_MESSAGES.failed} />
          ) : null}
          {failed.done ? (
            <ErrorMessage text={TASK_COLUMN_MESSAGES.doneFailed} />
          ) : null}
          <div className={styles.toolbar}>
            <button type="button" {...buttonProps("secondary")} disabled={busy} onClick={() => start({ kind: "add" })}>
              Add column
            </button>
            <button
              type="button"
              {...buttonProps("secondary")}
              disabled={busy}
              aria-expanded={board.manageOpen}
              onClick={board.toggleManage}
            >
              Manage tags
            </button>
            <TaskFilters
              values={board.activeFilters}
              tags={board.tags}
              matching={board.shownTasks.length}
              total={board.viewTotal}
              onChange={board.changeFilters}
              onClear={() => board.changeFilters(NO_FILTERS)}
            />
            <SprintPanel
              sprints={sprint.sprints}
              taskCounts={sprint.sprintTaskCounts}
              open={
                open?.kind === "add-sprint"
                  ? { kind: "add" }
                  : open?.kind === "delete-sprint"
                    ? { kind: "delete", id: open.id }
                    : null
              }
              busy={busy}
              deleteMessage={failed.sprintDelete ? SPRINT_MESSAGES.deleteFailed : undefined}
              addRef={board.focus.addSprintRef}
              onOpenAdd={() => start({ kind: "add-sprint" })}
              onOpenDelete={(id) => start({ kind: "delete-sprint", id })}
              onClose={() => start(null)}
              onSubmit={sprint.createSprint}
              onConfirmDelete={(id) => void sprint.deleteSprint(id)}
              view={sprint.activeView}
              onView={(id) => {
                start(null);
                sprint.showView(id);
              }}
              note={sprint.viewNote}
              onBurndown={() => {
                if (sprint.activeView !== null) sprint.openBurndown(sprint.activeView);
              }}
              burndownRef={sprint.burndownButtonRef}
            />
          </div>
          {board.manageOpen ? (
            <TagManager
              tags={board.tags}
              links={board.links}
              busy={busy}
              onCreate={board.createTag}
              onChange={board.changeTag}
              onDelete={board.deleteTag}
            />
          ) : null}
          {open?.kind === "add" ? (
            <FormWindow
              title="Add column"
              thing="column"
              formId="add-column"
              dirty={addDirty}
              busy={busy}
              onClose={() => start(null)}
            >
              <NameForm
                initial=""
                formId="add-column"
                onDirtyChange={setAddDirty}
                busy={busy}
                message={board.formMessage}
                onSubmit={(typed) => void board.saveColumn(typed, undefined)}
                onCancel={() => start(null)}
              />
            </FormWindow>
          ) : null}
          {columns.length === 0 ? (
            <p role="status" className={styles.note}>
              {TASK_COLUMN_MESSAGES.empty}
            </p>
          ) : (
            <BoardDnd columns={columns} tasks={board.shownTasks} disabled={busy} onMove={(move) => void board.moveTask(move, "drag")}>
              <ol aria-label="Columns" className={styles.columns}>
                {columns.map((column, index) => (
                  <BoardColumn
                    key={column.id}
                    board={board}
                    column={column}
                    lane={index % 3}
                    onOpenNote={props.onOpenNote}
                    onOpenPost={props.onOpenPost}
                  />
                ))}
              </ol>
            </BoardDnd>
          )}
          {burndown !== null && sprint.activeSprint !== null && burndown.sprintId === sprint.activeSprint.id ? (
            <BurndownPanel key={burndown.run} sprint={sprint.activeSprint} state={burndown.state} onClose={sprint.closeBurndown} />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
