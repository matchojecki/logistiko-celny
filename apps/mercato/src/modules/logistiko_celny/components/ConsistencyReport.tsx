"use client"
import * as React from 'react'

interface ConsistencyCheckData {
  id: string
  field: string
  label: string
  sourceDoc1: string
  sourceDoc2: string
  value1: unknown
  value2: unknown
  status: 'ok' | 'mismatch' | 'missing'
  discrepancy: string | null
}

interface ConsistencyReportProps {
  checks: ConsistencyCheckData[]
}

const STATUS_ICONS: Record<string, { icon: string; color: string }> = {
  ok: { icon: '\u2705', color: 'text-green-400' },
  mismatch: { icon: '\u26A0\uFE0F', color: 'text-amber-400' },
  missing: { icon: '\u274C', color: 'text-red-400' },
}

function formatCheckValue(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'number') return value.toLocaleString()
  return String(value)
}

export default function ConsistencyReport({ checks }: ConsistencyReportProps) {
  // Sort: mismatches first, then missing, then ok
  const statusOrder: Record<string, number> = { mismatch: 0, missing: 1, ok: 2 }
  const sorted = [...checks].sort(
    (checkA, checkB) => (statusOrder[checkA.status] ?? 3) - (statusOrder[checkB.status] ?? 3),
  )

  const mismatchCount = checks.filter((check) => check.status === 'mismatch').length
  const missingCount = checks.filter((check) => check.status === 'missing').length
  const okCount = checks.filter((check) => check.status === 'ok').length

  return (
    <div className="space-y-3">
      {/* Summary */}
      <div className="flex gap-4 text-sm">
        <span className="text-amber-400 font-medium">{mismatchCount} mismatches</span>
        <span className="text-red-400 font-medium">{missingCount} missing</span>
        <span className="text-green-400 font-medium">{okCount} OK</span>
      </div>

      {/* Check table */}
      <div className="rounded-lg border border-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              <th className="text-left px-3 py-2 font-medium text-foreground w-8"></th>
              <th className="text-left px-3 py-2 font-medium text-foreground">Field</th>
              <th className="text-left px-3 py-2 font-medium text-foreground">Source 1</th>
              <th className="text-left px-3 py-2 font-medium text-foreground">Value 1</th>
              <th className="text-left px-3 py-2 font-medium text-foreground">Source 2</th>
              <th className="text-left px-3 py-2 font-medium text-foreground">Value 2</th>
              <th className="text-left px-3 py-2 font-medium text-foreground">Discrepancy</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((check) => {
              const statusInfo = STATUS_ICONS[check.status] ?? STATUS_ICONS.ok
              return (
                <tr
                  key={check.id}
                  className={`border-b border-border ${
                    check.status === 'mismatch' ? 'bg-amber-500/10' :
                    check.status === 'missing' ? 'bg-red-500/10' : ''
                  }`}
                >
                  <td className="px-3 py-1.5 text-center">{statusInfo.icon}</td>
                  <td className="px-3 py-1.5 font-medium text-xs text-foreground">{check.label}</td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">{check.sourceDoc1}</td>
                  <td className="px-3 py-1.5 text-xs text-foreground">{formatCheckValue(check.value1)}</td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">{check.sourceDoc2}</td>
                  <td className="px-3 py-1.5 text-xs text-foreground">{formatCheckValue(check.value2)}</td>
                  <td className={`px-3 py-1.5 text-xs ${check.status === 'mismatch' ? 'text-red-400 font-medium' : 'text-muted-foreground'}`}>
                    {check.discrepancy ?? '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
