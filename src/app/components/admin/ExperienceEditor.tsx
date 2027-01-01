"use client";

import {
  newExperience,
  checkExperience,
  experienceEditorFromData,
  experienceMonthReason,
  experienceLabel,
  experienceYearText,
  EXPERIENCE_MESSAGES,
  experienceToData,
  type ExperienceContent,
} from "@/lib/admin/experience";
import { createHttpListStore } from "@/lib/admin/listClient";
import { currentMonthUtc, isMonthText } from "@/lib/admin/months";
import { experienceSearchTitle, type ListScreenHooks } from "@/lib/admin/search";
import ListEditor, { type ListFieldsProps } from "./ListEditor";
import MonthPicker from "./MonthPicker";
import {
  FieldError,
  buttonProps,
  fieldProps,
  groupStyle,
  inputStyle,
  labelStyle,
  legendStyle,
  listStyle,
  statusStyle,
  textareaStyle,
} from "./formParts";

const store = createHttpListStore<ExperienceContent>(
  "/api/admin/experience/",
  (data) => experienceEditorFromData(data),
  experienceToData,
);

type TextKey = "title" | "company";

const TEXT_FIELDS: { key: TextKey; label: string }[] = [
  { key: "title", label: "Title" },
  { key: "company", label: "Company" },
];

function renderFields(props: ListFieldsProps<ExperienceContent>): React.ReactNode {
  const { value, onChange, errors, disabled } = props;

  function setDetail(index: number, text: string): void {
    onChange({ ...value, details: value.details.map((d, i) => (i === index ? text : d)) });
  }

  return (
    <>
      {TEXT_FIELDS.map((f) => {
        const errorId = `experience-${f.key}-error`;
        const inputId = `experience-${f.key}`;
        return (
          <div key={f.key} style={labelStyle}>
            <label htmlFor={inputId}>{f.label}</label>
            <input
              id={inputId}
              type="text"
              style={inputStyle}
              value={value[f.key]}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}
              {...fieldProps(errorId, errors[f.key])}
            />
            <FieldError id={errorId} text={errors[f.key]} />
          </div>
        );
      })}
      <fieldset style={groupStyle}>
        <legend style={legendStyle}>Dates</legend>
        {(value.startMonth ?? "") === "" && (value.year !== "" || value.duration !== "") ? (
          <p id="experience-current-wording" style={statusStyle}>
            Current wording: {experienceYearText(value)}
          </p>
        ) : null}
        <MonthPicker
          id="experience-start-month"
          label="Start month"
          dialogLabel="Choose a start month"
          value={value.startMonth ?? ""}
          onChange={(m) =>
            onChange({
              ...value,
              startMonth: m,
              endMonth: value.endMonth ?? "",
              current: value.current === true,
            })
          }
          disabled={disabled}
          error={errors.startMonth}
          errorId="experience-startMonth-error"
          reasonFor={(m) => experienceMonthReason("start", m, value)}
          opensOn={() => currentMonthUtc()}
        />
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            id="experience-current"
            type="checkbox"
            checked={value.current === true}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...value,
                startMonth: value.startMonth ?? "",
                endMonth: "",
                current: e.target.checked,
              })
            }
          />
          I still work here
        </label>
        {value.current === true ? null : (
          <MonthPicker
            id="experience-end-month"
            label="End month"
            dialogLabel="Choose an end month"
            value={value.endMonth ?? ""}
            onChange={(m) =>
              onChange({ ...value, startMonth: value.startMonth ?? "", endMonth: m, current: false })
            }
            disabled={disabled}
            error={errors.endMonth}
            errorId="experience-endMonth-error"
            reasonFor={(m) => experienceMonthReason("end", m, value)}
            opensOn={() =>
              isMonthText(value.startMonth ?? "") ? (value.startMonth ?? "") : currentMonthUtc()
            }
          />
        )}
      </fieldset>
      <div style={labelStyle}>
        <label htmlFor="experience-description">Description</label>
        <textarea
          id="experience-description"
          style={textareaStyle}
          value={value.description}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
          {...fieldProps("experience-description-error", errors.description)}
        />
        <FieldError id="experience-description-error" text={errors.description} />
      </div>
      <fieldset style={groupStyle}>
        <legend style={legendStyle}>Details</legend>
        <ul aria-label="Detail lines" style={listStyle}>
          {value.details.map((line, index) => (
            <li
              key={index}
              style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}
            >
              <input
                type="text"
                aria-label={`Detail line ${index + 1}`}
                style={{ ...inputStyle, flex: "1 1 12rem", width: "auto", minWidth: 0 }}
                value={line}
                disabled={disabled}
                onChange={(e) => setDetail(index, e.target.value)}
              />
              <button
                type="button"
                aria-label={`Remove detail line ${index + 1}`}
                {...buttonProps("secondary")}
                disabled={disabled}
                onClick={() =>
                  onChange({ ...value, details: value.details.filter((_, i) => i !== index) })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div>
          <button
            type="button"
            {...buttonProps("secondary")}
            disabled={disabled}
            onClick={() => onChange({ ...value, details: [...value.details, ""] })}
          >
            Add detail line
          </button>
        </div>
      </fieldset>
    </>
  );
}

export default function ExperienceEditor(props: ListScreenHooks): React.JSX.Element {
  return (
    <ListEditor<ExperienceContent>
      openEntryId={props.openEntryId}
      search={
        props.onSearchItems
          ? { section: "experience", title: experienceSearchTitle, report: props.onSearchItems }
          : undefined
      }
      heading="Experience"
      store={store}
      label={experienceLabel}
      emptyContent={newExperience}
      check={checkExperience}
      renderFields={renderFields}
      emptyText={EXPERIENCE_MESSAGES.emptyList}
      columns={[
        { key: "title", header: "Title", render: (content) => <span>{content.title}</span> },
        { key: "company", header: "Company", render: (content) => content.company },
        { key: "year", header: "Year", render: (content) => experienceYearText(content) },
      ]}
    />
  );
}
