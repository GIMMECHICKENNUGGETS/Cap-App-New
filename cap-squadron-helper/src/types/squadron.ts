export type MemberRole = 'admin' | 'member';

export type RsvpStatus = 'yes' | 'maybe' | 'no' | 'na';

export type PromotionRequestType =
  | 'none'
  | 'drill_test'
  | 'sda_review'
  | 'promotion';

export interface MemberTypeConfig {
  id: string;
  label: string;
  canViewRoster: boolean;
  canViewChain: boolean;
  canManagePromotions?: boolean;
  isSystem?: boolean;
}

export interface MonthlyUniformEntry {
  week: number; // 1..5 (1st, 2nd, 3rd, 4th, 5th meeting of every month)
  label?: string; // e.g., "1st Meeting"
  cadetUniform: string;
  focusTopic?: string;
}

export interface MeetingBriefing {
  meetingDayOfWeek?: number; // 0 = Sunday .. 6 = Saturday (weekly recurring day)
  meetingTime?: string;
  location?: string;
  cadetUniform?: string;
  focusTopic?: string;
  safetyNote?: string;
  autoApplySchedule?: boolean; // when true, weekly uniform auto-computes from the nth weekday of any month
  monthlyUniformSchedule?: MonthlyUniformEntry[];
  // Legacy optional fields preserved for backward compatibility
  meetingDate?: string;
  uniformMonth?: string;
}

export interface ChainNode {
  id: string;
  roleTitle: string;
  memberUserId: string | null;
  customHolderName?: string;
  parentId: string | null;
  subordinatesLayout?: 'horizontal' | 'vertical';
}

export interface Squadron {
  id: string;
  name: string;
  charter_number?: string | null;
  region?: string | null;
  wing?: string | null;
  state?: string | null;
  created_by?: string | null;
  created_at?: string;
  join_code?: string | null;
  code?: string | null;
  invite_code?: string | null;
  chain_of_command?: ChainNode[] | null;
  chain_connections?: unknown[] | null;
  member_types?: MemberTypeConfig[] | null;
  next_meeting_briefing?: MeetingBriefing | null;
}

export interface SquadronMember {
  id: string;
  user_id: string;
  role: MemberRole;
  account_type: string;
  full_name: string;
  email: string;
  cap_id?: string | null;
  can_create_events: boolean;
  can_manage_promotions: boolean;
}

export interface StreamPost {
  id: string;
  squadron_id: string;
  author_id: string;
  content: string;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  squadron_id: string;
  created_by: string;
  name: string;
  event_date: string;
  event_time: string;
  location?: string | null;
  description?: string | null;
  invited_user_ids: string[];
  attendance_event_id?: string | null;
  created_at?: string;
}

export interface AttendanceEvent {
  id: string;
  squadron_id: string;
  created_by: string;
  name: string;
  event_date: string;
  event_time: string;
  created_at?: string;
}

export interface EventResponse {
  id?: string;
  event_id: string;
  user_id: string;
  status: RsvpStatus;
  updated_at?: string;
}

export interface EventCheckIn {
  id: string;
  squadron_id: string;
  calendar_event_id: string;
  user_id?: string | null;
  cap_id: string;
  member_name: string;
  checked_in_by?: string | null;
  checked_in_at: string;
  notes?: string | null;
}

export interface CadetProgressRecord {
  id?: string;
  squadron_id: string;
  user_id: string;
  current_grade: string;
  next_achievement: string;
  leadership_done: boolean;
  aerospace_done: boolean;
  fitness_done: boolean;
  character_done: boolean;
  drill_done: boolean;
  ready_for_review: boolean;
  request_type?: PromotionRequestType;
  requested_at?: string | null;
  testing_officer_notes: string;
  updated_at?: string;
}

export interface SquadronResource {
  id: string;
  squadron_id: string;
  created_by: string;
  title: string;
  url: string;
  category: string;
  description: string;
  created_at: string;
}
