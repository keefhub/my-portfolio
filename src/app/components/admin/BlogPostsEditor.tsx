"use client";

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  BLOG_MESSAGES,
  blogPostLabel,
  blogPostDateText,
  blogPostSlugText,
  blogPostFromData,
  blogPostToData,
  checkBlogPost,
  newBlogPost,
  sortBlogPosts,
  type BlogPostContent,
  type BlogStatus,
} from "@/lib/admin/blogposts";
import { photoSelection } from "@/lib/admin/profile";
import type { UploadedImage } from "@/lib/admin/images";
import {
  ListConflictError,
  ListNotFoundError,
  createHttpListStore,
} from "@/lib/admin/listClient";
import { listImages } from "@/lib/admin/imagesClient";
import PostPreview from "./PostPreview";
import DatePicker from "./DatePicker";
import PostBodyField, { type BodyMemory } from "./PostBodyField";
import type { ListScreenHooks } from "@/lib/admin/search";
import ListEditor, { StatusBadge, type ListFieldsProps } from "./ListEditor";
import { FieldError, ErrorMessage, fieldProps, groupStyle, inputStyle, labelStyle, legendStyle, textareaStyle, buttonProps } from "./formParts";

type ImagesState = { images: UploadedImage[]; failed: boolean };

function newPosition(): number {
  return 0;
}

const store = createHttpListStore<BlogPostContent>(
  "/api/admin/blog-posts/",
  blogPostFromData,
  blogPostToData,
);

function saveFailure(error: unknown): string | null {
  if (error instanceof ListConflictError) return BLOG_MESSAGES.slugTaken;
  if (error instanceof ListNotFoundError) return BLOG_MESSAGES.postGone;
  return null;
}

// Lives exactly as long as one open post window: the preview and the chosen
// body view survive Preview and Back to form, and end with the window.
function PostWindow({
  bodyMemory,
  setPreviewing,
  children,
}: {
  bodyMemory: RefObject<BodyMemory>;
  setPreviewing: Dispatch<SetStateAction<boolean>>;
  children: React.ReactNode;
}): React.ReactNode {
  useEffect(
    () => () => {
      setPreviewing(false);
      // Reset in place: PostBodyField holds this same object.
      Object.assign(bodyMemory.current, { view: null, failedBody: null, previewing: false });
    },
    [bodyMemory, setPreviewing],
  );
  return children;
}

export default function BlogPostsEditor(props: ListScreenHooks): React.JSX.Element {
  const [loaded, setLoaded] = useState<ImagesState>({ images: [], failed: false });

  useEffect(() => {
    let mounted = true;
    async function loadImages(): Promise<void> {
      let next: ImagesState;
      try {
        next = { images: await listImages(), failed: false };
      } catch {
        next = { images: [], failed: true };
      }
      if (!mounted) return;
      setLoaded(next);
    }
    void loadImages();
    return () => {
      mounted = false;
    };
  }, []);

  const bodyMemory = useRef<BodyMemory>({ view: null, failedBody: null, previewing: false });
  const [previewing, setPreviewing] = useState<boolean>(false);
  const { images, failed } = loaded;

  function renderFields(fields: ListFieldsProps<BlogPostContent>): React.ReactNode {
    return (
      <PostWindow bodyMemory={bodyMemory} setPreviewing={setPreviewing}>
        {renderBody(fields)}
      </PostWindow>
    );
  }

  function renderBody(fields: ListFieldsProps<BlogPostContent>): React.ReactNode {
    const { value, onChange, errors, disabled, mode } = fields;
    if (previewing) {
      return <PostPreview body={value.body} onBack={() => {
            bodyMemory.current.previewing = false;
            setPreviewing(false);
          }}
        />;
    }
    const selection = photoSelection(value.coverImage, images);
    return (
      <>
        <div style={labelStyle}>
          <label htmlFor="blog-title">Title</label>
          <input
            id="blog-title"
            type="text"
            style={inputStyle}
            value={value.title}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, title: e.target.value })}
            {...fieldProps("blog-title-error", errors.title)}
          />
          <FieldError id="blog-title-error" text={errors.title} />
        </div>
        <div style={labelStyle}>
          <label htmlFor="blog-excerpt">Excerpt</label>
          <textarea
            id="blog-excerpt"
            style={textareaStyle}
            value={value.excerpt}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, excerpt: e.target.value })}
            {...fieldProps("blog-excerpt-error", errors.excerpt)}
          />
          <FieldError id="blog-excerpt-error" text={errors.excerpt} />
        </div>
        <DatePicker
          id="blog-date"
          label="Date"
          value={value.date}
          onChange={(date) => onChange({ ...value, date })}
          disabled={disabled}
          error={errors.date}
          errorId="blog-date-error"
        />
        <div style={labelStyle}>
          <label htmlFor="blog-slug">Slug</label>
          <input
            id="blog-slug"
            type="text"
            style={inputStyle}
            value={value.slug}
            readOnly={mode === "edit"}
            disabled={disabled && mode !== "edit"}
            onChange={(e) => onChange({ ...value, slug: e.target.value })}
            {...fieldProps("blog-slug-error", errors.slug)}
          />
          <FieldError id="blog-slug-error" text={errors.slug} />
          {mode === "edit" && (
            <p style={{ margin: 0, color: "var(--muted)" }}>{BLOG_MESSAGES.slugFixed}</p>
          )}
        </div>
        <div style={labelStyle}>
          <label htmlFor="blog-tags">Tags</label>
          <input
            id="blog-tags"
            type="text"
            style={inputStyle}
            value={value.tags}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, tags: e.target.value })}
            {...fieldProps("blog-tags-error", errors.tags)}
          />
          <FieldError id="blog-tags-error" text={errors.tags} />
        </div>
        <fieldset style={groupStyle}>
          <legend style={legendStyle}>Cover image</legend>
          {failed && (
            <ErrorMessage text={BLOG_MESSAGES.imagesFailed} />
          )}
          <div style={labelStyle}>
            <label htmlFor="blog-cover-uploaded">Uploaded image</label>
            <select
              id="blog-cover-uploaded"
              style={inputStyle}
              value={selection.imageId}
              disabled={disabled}
              onChange={(e) => {
                const picked = images.find((i) => i.id === e.target.value);
                onChange({ ...value, coverImage: picked ? picked.url : "" });
              }}
            >
              <option value="">None</option>
              {images.map((image) => (
                <option key={image.id} value={image.id}>
                  {image.name}
                </option>
              ))}
            </select>
          </div>
          <div style={labelStyle}>
            <label htmlFor="blog-cover-path">Cover image path</label>
            <input
              id="blog-cover-path"
              type="text"
              style={inputStyle}
              value={selection.path}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, coverImage: e.target.value })}
            />
          </div>
        </fieldset>
        <div style={labelStyle}>
          <label htmlFor="blog-cover-alt">Cover alt text</label>
          <input
            id="blog-cover-alt"
            type="text"
            style={inputStyle}
            value={value.coverAlt}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, coverAlt: e.target.value })}
          />
        </div>
        <PostBodyField
          value={value.body}
          onChange={(body) => onChange({ ...value, body })}
          disabled={disabled}
          error={errors.body}
          memory={bodyMemory.current}
        />
        <button
          type="button"
          {...buttonProps("secondary")} style={{ alignSelf: "flex-start" }}
          disabled={disabled}
          onClick={() => {
            bodyMemory.current.previewing = true;
            setPreviewing(true);
          }}
        >
          Preview
        </button>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            minHeight: 44,
            color: "var(--foreground)",
          }}
        >
          <input
            type="checkbox"
            checked={value.featured}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, featured: e.target.checked })}
          />
          Featured
        </label>
        <div style={labelStyle}>
          <label htmlFor="blog-status">Status</label>
          <select
            id="blog-status"
            style={inputStyle}
            value={value.status}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, status: e.target.value as BlogStatus })}
          >
            <option value="Draft">Draft</option>
            <option value="Published">Published</option>
          </select>
        </div>
      </>
    );
  }

  return (
    <ListEditor<BlogPostContent>
      openEntryId={props.openEntryId}
      search={
        props.onSearchItems
          ? { section: "blog-posts", title: blogPostLabel, status: (content) => content.status, report: props.onSearchItems }
          : undefined
      }
      heading="Blog posts"
      store={store}
      label={blogPostLabel}
      emptyContent={() => newBlogPost()}
      check={checkBlogPost}
      renderFields={renderFields}
      emptyText={BLOG_MESSAGES.emptyList}
      listLabel={BLOG_MESSAGES.listLabel}
      addLabel={BLOG_MESSAGES.addLabel}
      thing="post"
      newPosition={newPosition}
      columns={[
        {
          key: "title",
          header: "Title",
          render: (content) => (
            <>
              <span>{blogPostLabel(content)}</span>
              <p style={{ margin: 0, color: "var(--muted)", overflowWrap: "anywhere" }}>
                {blogPostSlugText(content)}
              </p>
            </>
          ),
        },
        { key: "date", header: "Date", render: (content) => blogPostDateText(content) },
        {
          key: "status",
          header: "Status",
          render: (content) => (
            <StatusBadge
              tone={content.status === "Published" ? "published" : "draft"}
              text={content.status}
            />
          ),
        },
      ]}
      filter={{
        label: BLOG_MESSAGES.filterLabel,
        showAllLabel: BLOG_MESSAGES.showAll,
        choices: [
          {
            id: "published",
            label: "Published",
            matches: (content) => content.status === "Published",
            noMatchText: BLOG_MESSAGES.noPublished,
          },
          {
            id: "draft",
            label: "Draft",
            matches: (content) => content.status === "Draft",
            noMatchText: BLOG_MESSAGES.noDraft,
          },
        ],
      }}
      movable={false}
      order={sortBlogPosts}
      saveFailure={saveFailure}
      hideFormActions={previewing}
    />
  );
}
