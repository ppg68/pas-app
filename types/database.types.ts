import type { ContractApproval, ContractRequestRow } from "@/lib/domain/contractRequests"
import type { TripApproval, TripRow } from "@/lib/domain/trips"
import type { ExpenseApproval, ExpenseFileRow, ExpenseLineRow, ExpenseReportRow } from "@/lib/domain/expenses"

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  pas: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          id: string
          request_id: string
          role: Database["pas"]["Enums"]["app_role"] | null
          ts: string
          user_id: string | null
        }
        Insert: {
          action: string
          id?: string
          request_id: string
          role?: Database["pas"]["Enums"]["app_role"] | null
          ts?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          id?: string
          request_id?: string
          role?: Database["pas"]["Enums"]["app_role"] | null
          ts?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hq_counter: {
        Row: {
          id: boolean
          next_number: number
        }
        Insert: {
          id?: boolean
          next_number?: number
        }
        Update: {
          id?: boolean
          next_number?: number
        }
        Relationships: []
      }
      offers: {
        Row: {
          created_at: string
          id: string
          price: number
          request_id: string
          supplier: string
        }
        Insert: {
          created_at?: string
          id?: string
          price: number
          request_id: string
          supplier: string
        }
        Update: {
          created_at?: string
          id?: string
          price?: number
          request_id?: string
          supplier?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      contracts: {
        Row: {
          activity: string | null
          amount: number
          code_of_conduct: boolean
          contract_kind: string | null
          country: string | null
          created_at: string
          created_by: string | null
          criminal_record_check: boolean
          currency: string
          end_date: string | null
          id: string
          ir_code: string | null
          labor_inspectorate_notice: boolean
          public_body_authorization: boolean
          compliance_na: string[]
          legacy_id: string | null
          notes: string | null
          payment_terms: string | null
          privacy: boolean
          project_code: string | null
          project_deadline: string | null
          psea_policy: boolean
          referent: string | null
          role_title: string | null
          signed: boolean
          signed_date: string | null
          start_date: string | null
          status: Database["pas"]["Enums"]["contract_status"]
          subject: string
          technical_requirements_check: boolean
          typology: string | null
          unit: string | null
          updated_at: string
        }
        Insert: {
          activity?: string | null
          amount?: number
          code_of_conduct?: boolean
          contract_kind?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          criminal_record_check?: boolean
          currency?: string
          end_date?: string | null
          id?: string
          ir_code?: string | null
          labor_inspectorate_notice?: boolean
          public_body_authorization?: boolean
          compliance_na?: string[]
          legacy_id?: string | null
          notes?: string | null
          payment_terms?: string | null
          privacy?: boolean
          project_code?: string | null
          project_deadline?: string | null
          psea_policy?: boolean
          referent?: string | null
          role_title?: string | null
          signed?: boolean
          signed_date?: string | null
          start_date?: string | null
          status?: Database["pas"]["Enums"]["contract_status"]
          subject: string
          technical_requirements_check?: boolean
          typology?: string | null
          unit?: string | null
          updated_at?: string
        }
        Update: {
          activity?: string | null
          amount?: number
          code_of_conduct?: boolean
          contract_kind?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          criminal_record_check?: boolean
          currency?: string
          end_date?: string | null
          id?: string
          ir_code?: string | null
          labor_inspectorate_notice?: boolean
          public_body_authorization?: boolean
          compliance_na?: string[]
          legacy_id?: string | null
          notes?: string | null
          payment_terms?: string | null
          privacy?: boolean
          project_code?: string | null
          project_deadline?: string | null
          psea_policy?: boolean
          referent?: string | null
          role_title?: string | null
          signed?: boolean
          signed_date?: string | null
          start_date?: string | null
          status?: Database["pas"]["Enums"]["contract_status"]
          subject?: string
          technical_requirements_check?: boolean
          typology?: string | null
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contracts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_tranches: {
        Row: {
          amount: number
          contract_id: string
          created_at: string
          due_condition: string | null
          due_date: string | null
          id: string
          label: string | null
          notes: string | null
          paid: boolean
          paid_amount: number | null
          paid_date: string | null
          seq: number
        }
        Insert: {
          amount?: number
          contract_id: string
          created_at?: string
          due_condition?: string | null
          due_date?: string | null
          id?: string
          label?: string | null
          notes?: string | null
          paid?: boolean
          paid_amount?: number | null
          paid_date?: string | null
          seq?: number
        }
        Update: {
          amount?: number
          contract_id?: string
          created_at?: string
          due_condition?: string | null
          due_date?: string | null
          id?: string
          label?: string | null
          notes?: string | null
          paid?: boolean
          paid_amount?: number | null
          paid_date?: string | null
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "contract_tranches_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_invoices: {
        Row: {
          amount: number
          contract_id: string | null
          created_at: string
          description: string | null
          id: string
          invoice_date: string | null
          invoice_number: string | null
          legacy_contract_id: string
          notes: string | null
          paid_amount: number | null
          payment_date: string | null
          payment_note: string | null
          protocol: string | null
          subject: string | null
        }
        Insert: {
          amount?: number
          contract_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          legacy_contract_id: string
          notes?: string | null
          paid_amount?: number | null
          payment_date?: string | null
          payment_note?: string | null
          protocol?: string | null
          subject?: string | null
        }
        Update: {
          amount?: number
          contract_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          legacy_contract_id?: string
          notes?: string | null
          paid_amount?: number | null
          payment_date?: string | null
          payment_note?: string | null
          protocol?: string | null
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contract_invoices_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          amount: number
          balance_due: number | null
          budget_line: string | null
          contract_id: string | null
          contract_number: string | null
          contract_value: number | null
          created_at: string
          cup: string | null
          currency: string
          file_name: string | null
          file_path: string | null
          file_size: number | null
          due_date: string | null
          id: string
          ir_number: string | null
          notes: string | null
          pa_signed: boolean
          payment_date: string | null
          payment_note: string | null
          project_code: string | null
          protocol: string | null
          request_id: string | null
          supplier: string | null
          withholding: number | null
        }
        Insert: {
          amount?: number
          balance_due?: number | null
          budget_line?: string | null
          contract_id?: string | null
          contract_number?: string | null
          contract_value?: number | null
          created_at?: string
          cup?: string | null
          currency?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          due_date?: string | null
          id?: string
          ir_number?: string | null
          notes?: string | null
          pa_signed?: boolean
          payment_date?: string | null
          payment_note?: string | null
          project_code?: string | null
          protocol?: string | null
          request_id?: string | null
          supplier?: string | null
          withholding?: number | null
        }
        Update: {
          amount?: number
          balance_due?: number | null
          budget_line?: string | null
          contract_id?: string | null
          contract_number?: string | null
          contract_value?: number | null
          created_at?: string
          cup?: string | null
          currency?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          due_date?: string | null
          id?: string
          ir_number?: string | null
          notes?: string | null
          pa_signed?: boolean
          payment_date?: string | null
          payment_note?: string | null
          project_code?: string | null
          protocol?: string | null
          request_id?: string | null
          supplier?: string | null
          withholding?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      fuel_prices: {
        Row: { week_start: string; petrol: number | null; diesel: number | null; lpg: number | null; methane: number | null; electricity: number | null }
        Insert: { week_start: string; petrol?: number | null; diesel?: number | null; lpg?: number | null; methane?: number | null; electricity?: number | null }
        Update: { week_start?: string; petrol?: number | null; diesel?: number | null; lpg?: number | null; methane?: number | null; electricity?: number | null }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          callisto_account: string | null
          can_file_for_others: boolean
          full_name: string
          id: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          callisto_account?: string | null
          can_file_for_others?: boolean
          full_name: string
          id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          callisto_account?: string | null
          can_file_for_others?: boolean
          full_name?: string
          id?: string
        }
        Relationships: []
      }
      invoice_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          invoice_id: string
          note: string | null
          payment_authorization_id: string | null
          payment_date: string | null
        }
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          invoice_id: string
          note?: string | null
          payment_authorization_id?: string | null
          payment_date?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          invoice_id?: string
          note?: string | null
          payment_authorization_id?: string | null
          payment_date?: string | null
        }
        Relationships: []
      }
      contract_requests: {
        Row: ContractRequestRow
        Insert: Partial<ContractRequestRow>
        Update: Partial<ContractRequestRow>
        Relationships: []
      }
      contract_approvals: {
        Row: ContractApproval
        Insert: Partial<ContractApproval>
        Update: Partial<ContractApproval>
        Relationships: []
      }
      expense_reports: {
        Row: ExpenseReportRow
        Insert: Partial<ExpenseReportRow>
        Update: Partial<ExpenseReportRow>
        Relationships: []
      }
      expense_lines: {
        Row: ExpenseLineRow
        Insert: Partial<ExpenseLineRow>
        Update: Partial<ExpenseLineRow>
        Relationships: []
      }
      expense_approvals: {
        Row: ExpenseApproval
        Insert: Partial<ExpenseApproval>
        Update: Partial<ExpenseApproval>
        Relationships: []
      }
      expense_files: {
        Row: ExpenseFileRow
        Insert: Partial<ExpenseFileRow>
        Update: Partial<ExpenseFileRow>
        Relationships: []
      }
      trip_requests: {
        Row: TripRow
        Insert: Partial<TripRow>
        Update: Partial<TripRow>
        Relationships: []
      }
      trip_approvals: {
        Row: TripApproval
        Insert: Partial<TripApproval>
        Update: Partial<TripApproval>
        Relationships: []
      }
      payment_authorization_signatures: {
        Row: {
          payment_authorization_id: string
          signed_at: string
          signed_by: string
          signer_role: Database["pas"]["Enums"]["app_role"]
        }
        Insert: {
          payment_authorization_id: string
          signed_at?: string
          signed_by: string
          signer_role: Database["pas"]["Enums"]["app_role"]
        }
        Update: {
          payment_authorization_id?: string
          signed_at?: string
          signed_by?: string
          signer_role?: Database["pas"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      payment_authorization_invoices: {
        Row: {
          added_at: string
          invoice_id: string
          payment_authorization_id: string
        }
        Insert: {
          added_at?: string
          invoice_id: string
          payment_authorization_id: string
        }
        Update: {
          added_at?: string
          invoice_id?: string
          payment_authorization_id?: string
        }
        Relationships: []
      }
      payment_authorizations: {
        Row: {
          advance_invoice_linked_at: string | null
          advance_reason: string | null
          advance_reason_other: string | null
          advance_reminder_sent_at: string | null
          amount: number
          authorized_at: string | null
          authorized_by: string | null
          authorized_role: Database["pas"]["Enums"]["app_role"] | null
          balance_after: number | null
          bank_description: string | null
          beneficiary: string
          communication_activity: boolean
          created_at: string
          currency: string
          description: string
          donor_procedure: string | null
          euro_equivalent: number | null
          id: string
          is_advance: boolean
          invoice_id: string | null
          pa_date: string
          payment_details: string | null
          payment_type: string
          payment_type_other: string | null
          prepared_by: string | null
          request_id: string
          status: string
        }
        Insert: {
          advance_reason?: string | null
          advance_reason_other?: string | null
          amount: number
          balance_after?: number | null
          bank_description?: string | null
          beneficiary: string
          communication_activity?: boolean
          currency?: string
          description: string
          donor_procedure?: string | null
          euro_equivalent?: number | null
          invoice_id?: string | null
          is_advance?: boolean
          payment_details?: string | null
          payment_type?: string
          payment_type_other?: string | null
          prepared_by?: string | null
          request_id: string
          status?: string
        }
        Update: {
          advance_invoice_linked_at?: string | null
          advance_reminder_sent_at?: string | null
          amount?: number
          balance_after?: number | null
          bank_description?: string | null
          beneficiary?: string
          communication_activity?: boolean
          currency?: string
          description?: string
          donor_procedure?: string | null
          euro_equivalent?: number | null
          invoice_id?: string | null
          payment_details?: string | null
          payment_type?: string
          payment_type_other?: string | null
        }
        Relationships: []
      }
      countries: {
        Row: {
          active: boolean
          ap_name: string | null
          code: string
          created_at: string
          currency: string
          name: string
        }
        Insert: {
          active?: boolean
          ap_name?: string | null
          code: string
          created_at?: string
          currency: string
          name: string
        }
        Update: {
          active?: boolean
          ap_name?: string | null
          code?: string
          created_at?: string
          currency?: string
          name?: string
        }
        Relationships: []
      }
      country_roles: {
        Row: {
          country: string
          role: Database["pas"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          country: string
          role: Database["pas"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          country?: string
          role?: Database["pas"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      pending_country_roles: {
        Row: {
          country: string
          created_at: string
          created_by: string | null
          email: string
          role: Database["pas"]["Enums"]["app_role"]
        }
        Insert: {
          country: string
          created_at?: string
          created_by?: string | null
          email: string
          role: Database["pas"]["Enums"]["app_role"]
        }
        Update: {
          country?: string
          created_at?: string
          created_by?: string | null
          email?: string
          role?: Database["pas"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      pending_roles: {
        Row: {
          created_at: string
          created_by: string | null
          email: string
          role: Database["pas"]["Enums"]["app_role"]
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          email: string
          role: Database["pas"]["Enums"]["app_role"]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string
          role?: Database["pas"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      project_assignments: {
        Row: {
          car_user_id: string | null
          pm_user_id: string | null
          project_code: string
        }
        Insert: {
          car_user_id?: string | null
          pm_user_id?: string | null
          project_code: string
        }
        Update: {
          car_user_id?: string | null
          pm_user_id?: string | null
          project_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_assignments_car_user_id_fkey"
            columns: ["car_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_assignments_pm_user_id_fkey"
            columns: ["pm_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      request_documents: {
        Row: {
          checked: boolean
          checked_at: string | null
          checked_by: string | null
          doc_key: string
          request_id: string
        }
        Insert: {
          checked?: boolean
          checked_at?: string | null
          checked_by?: string | null
          doc_key: string
          request_id: string
        }
        Update: {
          checked?: boolean
          checked_at?: string | null
          checked_by?: string | null
          doc_key?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_documents_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "request_documents_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      request_files: {
        Row: {
          archived_at: string | null
          archived_path: string | null
          doc_key: string
          file_name: string
          id: string
          mime_type: string | null
          protocol: string | null
          request_id: string
          size_bytes: number
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }
        Insert: {
          archived_at?: string | null
          archived_path?: string | null
          doc_key: string
          file_name: string
          id?: string
          mime_type?: string | null
          protocol?: string | null
          request_id: string
          size_bytes: number
          storage_path: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_path?: string | null
          doc_key?: string
          file_name?: string
          id?: string
          mime_type?: string | null
          protocol?: string | null
          request_id?: string
          size_bytes?: number
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "request_files_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      request_approvers: {
        Row: {
          notified_at: string | null
          request_id: string
          signer_role: Database["pas"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          notified_at?: string | null
          request_id: string
          signer_role: Database["pas"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          notified_at?: string | null
          request_id?: string
          signer_role?: Database["pas"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "request_approvers_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "request_approvers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      requests: {
        Row: {
          budget_line: string
          code: string
          coordination_cost: boolean
          direct_supplier: string | null
          allocations: Json
          payment_only: boolean
          pay_category: string | null
          country: string
          created_at: string
          cup_code: string | null
          currency: string
          derogation: boolean
          derogation_reason: string | null
          derogation_date: string | null
          donor_procedure: string | null
          increment_amount: number
          increment_reason: string | null
          description: string
          estimated_price: number
          estimated_price_eur: number | null
          folder_path: string | null
          id: string
          initiated_by: string | null
          ir_number: string | null
          is_legacy: boolean
          legacy_ir_number: string | null
          legacy_initiator_name: string | null
          legacy_protocol: string | null
          legacy_note: string | null
          institutional_activity: boolean
          occasional_collaborator: boolean
          pm_required: boolean
          archive_requested_at: string | null
          archive_requested_by: string | null
          archive_done_at: string | null
          rejected_at: string | null
          rejected_by: string | null
          rejected_reason: string | null
          proc_code: Database["pas"]["Enums"]["proc_code"]
          project_code: string
          stage: Database["pas"]["Enums"]["request_stage"]
          updated_at: string
          winner_note: string | null
          winner_offer_id: string | null
        }
        Insert: {
          budget_line: string
          code: string
          coordination_cost?: boolean
          direct_supplier?: string | null
          allocations?: Json
          payment_only?: boolean
          pay_category?: string | null
          country: string
          created_at?: string
          cup_code?: string | null
          currency?: string
          derogation?: boolean
          derogation_reason?: string | null
          derogation_date?: string | null
          donor_procedure?: string | null
          increment_amount?: number
          increment_reason?: string | null
          description: string
          estimated_price: number
          estimated_price_eur?: number | null
          folder_path?: string | null
          id?: string
          initiated_by?: string | null
          ir_number?: string | null
          is_legacy?: boolean
          legacy_ir_number?: string | null
          legacy_initiator_name?: string | null
          legacy_protocol?: string | null
          legacy_note?: string | null
          institutional_activity?: boolean
          occasional_collaborator?: boolean
          pm_required?: boolean
          archive_requested_at?: string | null
          archive_requested_by?: string | null
          archive_done_at?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejected_reason?: string | null
          proc_code: Database["pas"]["Enums"]["proc_code"]
          project_code: string
          stage?: Database["pas"]["Enums"]["request_stage"]
          updated_at?: string
          winner_note?: string | null
          winner_offer_id?: string | null
        }
        Update: {
          budget_line?: string
          code?: string
          coordination_cost?: boolean
          direct_supplier?: string | null
          allocations?: Json
          payment_only?: boolean
          pay_category?: string | null
          country?: string
          created_at?: string
          cup_code?: string | null
          currency?: string
          derogation?: boolean
          derogation_reason?: string | null
          derogation_date?: string | null
          donor_procedure?: string | null
          increment_amount?: number
          increment_reason?: string | null
          description?: string
          estimated_price?: number
          estimated_price_eur?: number | null
          folder_path?: string | null
          id?: string
          initiated_by?: string | null
          ir_number?: string | null
          is_legacy?: boolean
          legacy_ir_number?: string | null
          legacy_initiator_name?: string | null
          legacy_protocol?: string | null
          legacy_note?: string | null
          institutional_activity?: boolean
          occasional_collaborator?: boolean
          pm_required?: boolean
          archive_requested_at?: string | null
          archive_requested_by?: string | null
          archive_done_at?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejected_reason?: string | null
          proc_code?: Database["pas"]["Enums"]["proc_code"]
          project_code?: string
          stage?: Database["pas"]["Enums"]["request_stage"]
          updated_at?: string
          winner_note?: string | null
          winner_offer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_winner_offer"
            columns: ["winner_offer_id"]
            isOneToOne: false
            referencedRelation: "offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "requests_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      signatures: {
        Row: {
          id: string
          phase: string
          request_id: string
          signed_at: string | null
          signed_by: string | null
          signer_role: Database["pas"]["Enums"]["app_role"]
        }
        Insert: {
          id?: string
          phase: string
          request_id: string
          signed_at?: string | null
          signed_by?: string | null
          signer_role: Database["pas"]["Enums"]["app_role"]
        }
        Update: {
          id?: string
          phase?: string
          request_id?: string
          signed_at?: string | null
          signed_by?: string | null
          signer_role?: Database["pas"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "signatures_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signatures_signed_by_fkey"
            columns: ["signed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          role: Database["pas"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          role: Database["pas"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          role?: Database["pas"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_increment: {
        Args: { req_id: string; amount: number; reason: string }
        Returns: Json
      }
      add_pa_invoice: {
        Args: { pa_id: string; inv_id: string }
        Returns: undefined
      }
      link_advance_invoice: {
        Args: { pa_id: string; inv_id: string }
        Returns: undefined
      }
      authorize_payment: {
        Args: { pa_id: string; as_role: Database["pas"]["Enums"]["app_role"] }
        Returns: Json
      }
      contract_role_holders: {
        Args: { r: Database["pas"]["Enums"]["app_role"] }
        Returns: { id: string; full_name: string; email: string | null }[]
      }
      expense_superiors: {
        Args: Record<PropertyKey, never>
        Returns: { id: string; full_name: string; email: string | null }[]
      }
      sign_contract_request: {
        Args: { rid: string; as_role: Database["pas"]["Enums"]["app_role"] }
        Returns: Json
      }
      sign_expense_report: {
        Args: { rid: string; as_role: Database["pas"]["Enums"]["app_role"] }
        Returns: Json
      }
      set_expense_paid: { Args: { rid: string; paid: boolean }; Returns: undefined }
      reopen_expense_report: { Args: { rid: string }; Returns: undefined }
      cap_verify_expense_report: { Args: { rid: string }; Returns: undefined }
      cap_return_expense_report: { Args: { rid: string }; Returns: undefined }
      register_expense_report: { Args: { rid: string; protocol: string; note: string | null }; Returns: undefined }
      sign_trip_request: {
        Args: { rid: string; as_role: Database["pas"]["Enums"]["app_role"] }
        Returns: Json
      }
      save_trip_letter: { Args: { rid: string; p_letter: Json | null; p_text: Json | null; p_set_text: boolean }; Returns: undefined }
      trip_person_geko: { Args: { p_name: string }; Returns: { gender: string | null; oikos_band: string | null }[] }
      ensure_profile: { Args: never; Returns: undefined }
      has_contracts_access: { Args: { uid: string }; Returns: boolean }
      is_admin: { Args: { uid: string }; Returns: boolean }
      is_member: { Args: { uid: string }; Returns: boolean }
      is_rac_or_car: { Args: { uid: string }; Returns: boolean }
      next_hq_number: { Args: never; Returns: number }
      country_project_list: {
        Args: { c: string }
        Returns: { codice: string; titolo: string }[]
      }
      country_role_holders: {
        Args: { c: string; r: string }
        Returns: { email: string; full_name: string; id: string }[]
      }
      next_ir_number: { Args: { office: string }; Returns: string }
      remove_person: { Args: { target: string }; Returns: undefined }
    }
    Enums: {
      app_role: "BH" | "PM" | "LOG" | "CAR" | "RAC" | "DG" | "CONTRACTS" | "CAP" | "ADMIN"
      contract_status: "in_corso" | "concluso" | "annullato"
      proc_code: "DIR" | "SQ" | "3Q" | "SP" | "TEN"
      request_stage:
        | "request"
        | "ir_auth"
        | "offers"
        | "winner"
        | "documents"
        | "payment"
        | "completed"
        | "rejected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "pas">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  pas: {
    Enums: {
      app_role: ["BH", "PM", "LOG", "CAR", "RAC", "DG", "CONTRACTS", "CAP", "ADMIN"],
      contract_status: ["in_corso", "concluso", "annullato"],
      proc_code: ["DIR", "SQ", "3Q", "SP", "TEN"],
      request_stage: [
        "request",
        "ir_auth",
        "offers",
        "winner",
        "documents",
        "payment",
        "completed",
        "rejected",
      ],
    },
  },
} as const
