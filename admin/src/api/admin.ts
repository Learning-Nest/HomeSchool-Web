import type { ApiClient } from './client'
import type {
  ActivityEvent,
  ActivityStatus,
  AdminActivityDetail,
  AdminActivitySummary,
  AdminStats,
  AiImageRequest,
  AiImageResult,
  LibraryQuery,
  LibrarySearch,
  AssetInfo,
  Assignment,
  AssignmentCreated,
  BulkAssignmentResult,
  AssignmentQuery,
  Board,
  BookDetail,
  BookSummary,
  Bundle,
  BundleReport,
  Coverage,
  EducatorActivity,
  EducatorCreated,
  EducatorInvited,
  EducatorSummary,
  Level,
  LessonRef,
  Placement,
  PolicyScope,
  ReleasePolicy,
  ReleasePolicyValues,
  ReleasePreview,
  Skill,
  StaffMe,
  Subject,
  ValidationResult,
} from './types'

export interface ActivityQuery {
  status?: string
  subject?: string
  /** Only for admins: show one educator's activities. */
  author?: string
  q?: string
  /** Activities whose level range includes this level code. */
  level?: string
  limit: number
  offset: number
}

export interface LogQuery {
  actor_id?: string
  action?: string
  activity_id?: string
  /** Dates as YYYY-MM-DD. */
  from?: string
  to?: string
  limit?: number
  offset?: number
}

const seg = encodeURIComponent

/** The endpoints of the staff API (/v1/admin/*): educators use the writing half, admins everything. */
export function createAdminApi(client: ApiClient) {
  return {
    me: (signal?: AbortSignal) => client.get<StaffMe>('/admin/me', { signal }),
    stats: (signal?: AbortSignal) => client.get<AdminStats>('/admin/stats', { signal }),
    subjects: (signal?: AbortSignal) => client.get<Subject[]>('/curriculum/subjects', { signal }),
    levels: (signal?: AbortSignal) => client.get<Level[]>('/curriculum/levels', { signal }),
    skills: (query: { subject?: string } = {}, signal?: AbortSignal) =>
      client.get<Skill[]>('/curriculum/skills', { query: { ...query }, signal }),

    boards: (signal?: AbortSignal) => client.get<Board[]>('/curriculum/boards', { signal }),
    books: (query: { board?: string; grade?: string; subject?: string } = {}, signal?: AbortSignal) =>
      client.get<BookSummary[]>('/curriculum/books', { query: { ...query }, signal }),
    book: (code: string, signal?: AbortSignal) => client.get<BookDetail>(`/curriculum/books/${seg(code)}`, { signal }),
    /** Which lessons (of which textbooks) an activity belongs to. */
    activityLessons: (id: string, signal?: AbortSignal) =>
      client.get<Placement[]>(`/admin/activities/${seg(id)}/lessons`, { signal }),
    /** Replaces ALL of the activity's lesson links with this list. */
    setActivityLessons: (id: string, lessons: LessonRef[]) =>
      client.put<Placement[]>(`/admin/activities/${seg(id)}/lessons`, { lessons }),

    listActivities: (query: ActivityQuery, signal?: AbortSignal) =>
      client.get<AdminActivitySummary[]>('/admin/activities', { query: { ...query }, signal }),
    getActivity: (id: string, signal?: AbortSignal) =>
      client.get<AdminActivityDetail>(`/admin/activities/${seg(id)}`, { signal }),
    /** Creates a draft from the basics; everything else is checked later by Validate. */
    createActivity: (definition: Record<string, unknown>) =>
      client.post<AdminActivityDetail>('/admin/activities', { definition }),
    /** strict=false stores a half-finished draft (autosave); strict=true (admins, published edits) needs a valid one. */
    putDefinition: (id: string, definition: Record<string, unknown>, options: { strict?: boolean } = {}) =>
      client.put<AdminActivityDetail>(
        `/admin/activities/${seg(id)}/definition`,
        { definition },
        options.strict === undefined ? {} : { query: { strict: options.strict } },
      ),
    /** Dry run of the full check on unsaved content. Saves nothing. */
    checkDefinition: (definition: Record<string, unknown>, activityId?: string) =>
      client.post<ValidationResult>('/admin/activities/validate', { definition, activity_id: activityId ?? null }),
    /** Checks the SAVED content and records the result; Submit is only allowed while this exact content passed. */
    validateActivity: (id: string) => client.post<ValidationResult>(`/admin/activities/${seg(id)}/validate`, {}),
    submitActivity: (id: string) => client.post<AdminActivityDetail>(`/admin/activities/${seg(id)}/submit`, {}),
    setStatus: (id: string, status: ActivityStatus, note?: string) =>
      client.post<AdminActivityDetail>(
        `/admin/activities/${seg(id)}/status`,
        note ? { status, note } : { status },
      ),

    listAssets: (activityId: string, signal?: AbortSignal) =>
      client.get<AssetInfo[]>(`/admin/activities/${seg(activityId)}/assets`, { signal }),
    uploadAsset: (activityId: string, file: File, generationId?: string) =>
      client.request<AssetInfo>('POST', '/admin/assets', {
        query: generationId ? { activity_id: activityId, generation_id: generationId } : { activity_id: activityId },
        raw: { data: file, contentType: file.type },
      }),
    /** Pictures other educators already made with the AI generator and chose to use. An empty `q` lists the most used. */
    searchLibrary: (query: LibraryQuery, signal?: AbortSignal) =>
      client.get<LibrarySearch>('/admin/library/pictures', {
        query: { q: query.q, style: query.style, limit: query.limit ?? 24, offset: query.offset ?? 0 },
        signal,
      }),
    /** Copies a library picture into the activity (free: nothing is generated). */
    addFromLibrary: (activityId: string, pictureId: string) =>
      client.post<AssetInfo>(`/admin/activities/${seg(activityId)}/assets/from-library`, { picture_id: pictureId }),
    /** Asks the AI picture generator for pictures from a description. Slow: up to about two minutes. Saves nothing. */
    generateImage: (activityId: string, request: AiImageRequest, signal?: AbortSignal) =>
      client.post<AiImageResult>(`/admin/activities/${seg(activityId)}/images/generate`, { ...request }, { signal }),
    deleteAsset: (assetId: string) => client.delete(`/admin/assets/${seg(assetId)}`),

    importBundle: (bundle: Bundle, options: { dryRun: boolean; autoPublish: boolean }) =>
      client.post<BundleReport>('/admin/content/bundle', {
        ...bundle,
        dry_run: options.dryRun,
        auto_publish: options.autoPublish,
      }),

    listEducators: (signal?: AbortSignal) => client.get<EducatorSummary[]>('/admin/educators', { signal }),
    educatorActivity: (id: string, range: { from?: string; to?: string } = {}, signal?: AbortSignal) =>
      client.get<EducatorActivity>(`/admin/educators/${seg(id)}/activity`, { query: { ...range }, signal }),
    createEducator: (email: string, fullName: string) =>
      client.post<EducatorCreated>('/admin/educators', { email, full_name: fullName }),
    resendInvitation: (id: string) => client.post<EducatorInvited>(`/admin/educators/${seg(id)}/invite`, {}),
    resetEducatorPassword: (id: string) =>
      client.post<EducatorInvited>(`/admin/educators/${seg(id)}/reset-password`, {}),
    setEducatorActive: (id: string, active: boolean) =>
      client.patch<EducatorSummary>(`/admin/educators/${seg(id)}`, { active }),

    /** Hands a draft to an educator. A draft someone else holds is moved to the new person. */
    assignActivity: (activityId: string, body: { educator_id: string; requirements: string; due_date: string | null }) =>
      client.post<AssignmentCreated>(`/admin/activities/${seg(activityId)}/assignments`, body),
    /** Hands many drafts to one educator with one brief and due date; the educator gets a single email with the count. */
    bulkAssign: (body: { activity_ids: string[]; educator_id: string; requirements: string; due_date: string | null }) =>
      client.post<BulkAssignmentResult>('/admin/assignments/bulk', body),
    /** Admins: everyone's assignments. Educators: only their own. */
    listAssignments: (query: AssignmentQuery = {}, signal?: AbortSignal) =>
      client.get<Assignment[]>('/admin/assignments', { query: { ...query }, signal }),
    getAssignment: (id: string, signal?: AbortSignal) => client.get<Assignment>(`/admin/assignments/${seg(id)}`, { signal }),
    /** Only the fields that are present change; due_date null removes the date. */
    updateAssignment: (id: string, body: { requirements?: string; due_date?: string | null }) =>
      client.patch<Assignment>(`/admin/assignments/${seg(id)}`, body),
    cancelAssignment: (id: string) => client.post<Assignment>(`/admin/assignments/${seg(id)}/cancel`, {}),

    releasePolicies: (signal?: AbortSignal) => client.get<ReleasePolicy[]>('/admin/release-policies', { signal }),
    saveReleasePolicy: (scope: PolicyScope, values: ReleasePolicyValues) =>
      client.put<ReleasePolicy>('/admin/release-policies', values, { query: { board: scope.board, grade: scope.grade } }),
    deleteReleasePolicy: (scope: PolicyScope) =>
      client.delete('/admin/release-policies', { query: { board: scope.board, grade: scope.grade } }),
    coverage: (query: { board?: string; grade?: string; target_per_lesson?: number } = {}, signal?: AbortSignal) =>
      client.get<Coverage>('/admin/coverage', { query: { ...query }, signal }),
    releasePreview: (body: { board_code: string; grade: string; days: number }) =>
      client.post<ReleasePreview>('/admin/release-preview', body),

    activityLog: (query: LogQuery, signal?: AbortSignal) =>
      client.get<ActivityEvent[]>('/admin/activity-log', { query: { ...query }, signal }),
    activityLogCsv: (query: LogQuery) =>
      client.download('/admin/activity-log', { query: { ...query, format: 'csv' } }),
  }
}

export type AdminApi = ReturnType<typeof createAdminApi>
