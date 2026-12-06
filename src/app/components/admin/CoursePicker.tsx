"use client";

import { useState } from "react";
import { courseKey, type CourseGroup } from "@/lib/admin/notes";
import {
  buttonStyle,
  fieldStackStyle,
  groupStyle,
  inputStyle,
  labelStyle,
  legendStyle,
  mutedTextStyle,
  optionStyle,
  optionTextStyle,
  radioStyle,
  rowStyle,
  tightListStyle,
} from "./formParts";

// The Courses fieldset of the Ask form: a filter box, the picked courses and the course checkboxes.
export default function CoursePicker(props: {
  groups: CourseGroup[];
  picked: string[];
  onChange: (picked: string[]) => void;
  disabled: boolean;
}): React.JSX.Element {
  const { groups, picked, onChange } = props;
  const [filter, setFilter] = useState("");
  const filterKey = courseKey(filter);
  const visible = groups.filter((group) => group.key.includes(filterKey));

  return (
    <fieldset disabled={props.disabled} style={groupStyle}>
      <legend style={legendStyle}>Courses</legend>
      {groups.length > 0 ? (
        <div
          style={fieldStackStyle}
        >
          <label htmlFor="ask-course-filter" style={labelStyle}>
            Filter courses
          </label>
          <input
            id="ask-course-filter"
            type="text"
            autoComplete="off"
            value={filter}
            style={inputStyle}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        </div>
      ) : null}
      {picked.length > 0 ? (
        <>
          <ul
            aria-label="Picked courses"
            style={tightListStyle}
          >
            {picked.map((key) => {
              const label =
                groups.find((group) => group.key === key)?.label ?? key;
              return (
                <li
                  key={key}
                  style={rowStyle}
                >
                  <span
                    style={{
                      ...optionTextStyle,
                      minWidth: 0,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {label}
                  </span>
                  <button
                    type="button"
                    style={buttonStyle}
                    onClick={() =>
                      onChange(picked.filter((entry) => entry !== key))
                    }
                  >
                    {"Remove " + label}
                  </button>
                </li>
              );
            })}
          </ul>
          <div style={{ minWidth: 0 }}>
            <button
              type="button"
              style={buttonStyle}
              onClick={() => onChange([])}
            >
              Clear
            </button>
          </div>
        </>
      ) : (
        <p style={mutedTextStyle}>
          No course picked: every note and post is searched.
        </p>
      )}
      {groups.length > 0 ? (
        <ul
          aria-label="Course options"
          style={tightListStyle}
        >
          {visible.map((group) => (
            <li key={group.key} style={{ minWidth: 0 }}>
              <label style={{ ...optionStyle, minWidth: 0 }}>
                <input
                  type="checkbox"
                  checked={picked.includes(group.key)}
                  onChange={() =>
                    onChange(
                      picked.includes(group.key)
                        ? picked.filter((entry) => entry !== group.key)
                        : [...picked, group.key],
                    )
                  }
                  style={radioStyle}
                />
                <span
                  style={{
                    ...optionTextStyle,
                    minWidth: 0,
                    overflowWrap: "anywhere",
                  }}
                >
                  {group.label}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {filterKey !== "" && visible.length === 0 ? (
        <p role="status" style={mutedTextStyle}>
          No course matches
        </p>
      ) : null}
    </fieldset>
  );
}
