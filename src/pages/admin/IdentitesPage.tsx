import { useEffect, useState } from 'react'
import { Helmet } from 'react-helmet-async'
import * as Dialog from '@radix-ui/react-dialog'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck, CircleX, Clock, X } from 'lucide-react'
import { useAuth } from '@/app/AuthContext'
import { Panel } from '@/components/dashboard/Panel'
import { SegmentedControl } from '@/components/dashboard/SegmentedControl'
import { StatusBadge } from '@/components/dashboard/StatusBadge'
import { FormDialog } from '@/components/ui/FormDialog'
import { getRaw, http, post } from '@/lib/api'
import { formatDateMedium } from '@/lib/format'
import { GhostButton, PrimaryButton } from './shared'

type Status = 'pending' | 'approved' | 'rejected'
type FileKind = 'front' | 'back' | 'selfie'

interface Verification {
  id: string
  status: Status
  document_type: string
  document_label: string
  document_number: string | null
  rejection_reason: string | null
  submitted_at: string
  reviewed_at: string | null
  files: FileKind[]
  member: {
    id: string
    member_number: string | null
    person_type: 'natural' | 'legal' | null
    first_name: string
    last_name: string
    legal_name: string | null
    email: string
    phone: string | null
  }
  reviewer: { id: string; name: string } | null
}

interface VerificationPage {
  data: Verification[]
  meta: { total: number }
}

const STATUS_BADGES = {
  pending: { label: 'En attente', tone: 'warning', icon: Clock },
  approved: { label: 'Validée', tone: 'success', icon: CircleCheck },
  rejected: { label: 'Rejetée', tone: 'danger', icon: CircleX },
} as const

const FILE_LABELS: Record<FileKind, string> = { front: 'Recto', back: 'Verso', selfie: 'Selfie' }

function memberName(member: Verification['member']): string {
  const person = `${member.first_name} ${member.last_name}`.trim()
  return member.legal_name ? `${member.legal_name} (représentant : ${person})` : person
}

/** Loads a protected file with the staff session and exposes it as a local object URL. */
function useProtectedFile(verificationId: string, file: FileKind) {
  const [state, setState] = useState<{ url: string; type: string } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    http
      .get<Blob>(`/admin/identity-verifications/${verificationId}/files/${file}`, { responseType: 'blob' })
      .then((response) => {
        if (cancelled) return
        url = URL.createObjectURL(response.data)
        setState({ url, type: response.data.type })
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [verificationId, file])

  return { state, failed }
}

function FilePreview({ verificationId, file }: { verificationId: string; file: FileKind }) {
  const { state, failed } = useProtectedFile(verificationId, file)

  return (
    <figure className="space-y-2">
      <figcaption className="text-xs font-bold uppercase tracking-wide text-[var(--color-text-muted)]">{FILE_LABELS[file]}</figcaption>
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl bg-[var(--chart-track)]">
        {failed && <p className="px-4 text-center text-sm text-[var(--color-danger)]">Fichier indisponible.</p>}
        {!failed && !state && <div className="h-full w-full animate-pulse" />}
        {state && state.type === 'application/pdf' && (
          <a href={state.url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-[var(--color-primary)] underline">
            Ouvrir le PDF
          </a>
        )}
        {state && state.type !== 'application/pdf' && (
          <a href={state.url} target="_blank" rel="noreferrer" className="h-full w-full">
            <img src={state.url} alt={FILE_LABELS[file]} className="h-full w-full object-contain" />
          </a>
        )}
      </div>
    </figure>
  )
}

function ReviewDialog({ verification, canReview, onClose }: { verification: Verification; canReview: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null)
  const pending = verification.status === 'pending'

  async function decide(path: string, body?: unknown) {
    await post(path, body)
    await queryClient.invalidateQueries({ queryKey: ['identity-verifications'] })
    onClose()
  }

  return (
    <>
      <Dialog.Root open={decision === null} onOpenChange={(open) => !open && onClose()}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-50 max-h-[92vh] w-[calc(100vw-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl bg-[var(--dash-card)] p-6 shadow-2xl outline-none">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Dialog.Title className="text-lg font-extrabold tracking-tight text-[var(--color-text)]">{memberName(verification.member)}</Dialog.Title>
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                  {[verification.member.member_number, verification.member.email, verification.member.phone].filter(Boolean).join(' · ')}
                </p>
              </div>
              <Dialog.Close aria-label="Fermer" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--color-text-muted)] hover:bg-[var(--chart-track)]">
                <X size={18} aria-hidden />
              </Dialog.Close>
            </div>

            <dl className="mb-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-[var(--color-text-muted)]">Pièce</dt>
                <dd className="font-semibold text-[var(--color-text)]">{verification.document_label}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--color-text-muted)]">Numéro déclaré</dt>
                <dd className="font-semibold text-[var(--color-text)]">{verification.document_number ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--color-text-muted)]">Envoyée le</dt>
                <dd className="font-semibold text-[var(--color-text)]">{formatDateMedium(verification.submitted_at)}</dd>
              </div>
            </dl>

            <div className="grid gap-4 sm:grid-cols-3">
              {verification.files.map((file) => (
                <FilePreview key={file} verificationId={verification.id} file={file} />
              ))}
            </div>

            {verification.rejection_reason && (
              <p className="mt-5 rounded-2xl bg-[var(--chart-track)] p-4 text-sm text-[var(--color-text)]">
                Motif du rejet : <strong>{verification.rejection_reason}</strong>
              </p>
            )}
            {verification.reviewer && verification.reviewed_at && (
              <p className="mt-3 text-xs text-[var(--color-text-muted)]">
                Décision de {verification.reviewer.name} le {formatDateMedium(verification.reviewed_at)}
              </p>
            )}

            {pending && canReview && (
              <div className="mt-6 flex flex-wrap justify-end gap-2">
                <GhostButton onClick={() => setDecision('reject')}>Rejeter</GhostButton>
                <PrimaryButton onClick={() => setDecision('approve')}>Valider l’identité</PrimaryButton>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {decision === 'approve' && (
        <FormDialog
          title="Valider l’identité"
          subtitle={memberName(verification.member)}
          fields={[]}
          submitLabel="Valider"
          confirmText="Confirmez-vous que la pièce est authentique et que le selfie correspond à la photo de la pièce ?"
          onClose={() => setDecision(null)}
          onSubmit={() => decide(`/admin/identity-verifications/${verification.id}/approve`)}
        />
      )}
      {decision === 'reject' && (
        <FormDialog
          title="Rejeter la vérification"
          subtitle={memberName(verification.member)}
          fields={[{ name: 'reason', label: 'Motif communiqué au membre (5 caractères minimum)', type: 'textarea', required: true }]}
          submitLabel="Rejeter"
          danger
          onClose={() => setDecision(null)}
          onSubmit={(values) => decide(`/admin/identity-verifications/${verification.id}/reject`, { reason: values.reason })}
        />
      )}
    </>
  )
}

export default function IdentitesPage() {
  const { can } = useAuth()
  const [status, setStatus] = useState<Status>('pending')
  const [selected, setSelected] = useState<Verification | null>(null)

  const query = useQuery({
    queryKey: ['identity-verifications', status],
    queryFn: () => getRaw<VerificationPage>('/admin/identity-verifications', { status, per_page: 50 }),
    staleTime: 0,
  })

  const items = query.data?.data ?? []

  return (
    <>
      <Helmet>
        <title>Identités — CECT Admin</title>
      </Helmet>

      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--color-text)]">Vérification d’identité</h1>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">Pièces d’identité et selfies envoyés par les membres. Un membre ne peut souscrire de pack qu’une fois son identité validée.</p>
          </div>
          <SegmentedControl
            label="Statut"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'pending', label: status === 'pending' && query.data ? `En attente (${query.data.meta.total})` : 'En attente' },
              { value: 'approved', label: 'Validées' },
              { value: 'rejected', label: 'Rejetées' },
            ]}
          />
        </header>

        <Panel title={status === 'pending' ? 'À examiner' : 'Décisions'} flush>
          {query.isPending && <div className="mx-5 mb-4 h-32 animate-pulse rounded-2xl bg-[var(--chart-track)]" />}
          {query.isError && (
            <p role="alert" className="px-6 pb-4 text-sm">
              Impossible de charger les vérifications.{' '}
              <button type="button" onClick={() => void query.refetch()} className="font-semibold text-[var(--color-primary)] underline">
                Réessayer
              </button>
            </p>
          )}
          {query.data && items.length === 0 && <p className="px-6 pb-5 text-sm text-[var(--color-text-muted)]">{status === 'pending' ? 'Aucune vérification en attente.' : 'Aucune décision pour le moment.'}</p>}
          <ul className="divide-y divide-[var(--color-border)]">
            {items.map((item) => {
              const badge = STATUS_BADGES[item.status]
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="truncate text-sm font-bold text-[var(--color-text)]">{memberName(item.member)}</p>
                    <p className="truncate text-xs text-[var(--color-text-muted)]">{[item.member.member_number, item.document_label].filter(Boolean).join(' · ')}</p>
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)]">{formatDateMedium(item.reviewed_at ?? item.submitted_at)}</p>
                  <StatusBadge label={badge.label} tone={badge.tone} icon={badge.icon} />
                  <button
                    type="button"
                    onClick={() => setSelected(item)}
                    className="inline-flex min-h-[40px] items-center rounded-xl bg-[var(--color-primary)] px-4 text-xs font-bold text-white"
                  >
                    {item.status === 'pending' ? 'Examiner' : 'Voir'}
                  </button>
                </li>
              )
            })}
          </ul>
        </Panel>
      </div>

      {selected && <ReviewDialog verification={selected} canReview={can('identity_verifications.review')} onClose={() => setSelected(null)} />}
    </>
  )
}
