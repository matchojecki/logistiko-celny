import { NextResponse } from 'next/server'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { EntityManager } from '@mikro-orm/postgresql'
import { CustomsShipment, HsClassification } from '../../../../../../../data/entities'
import { selectHsCodeSchema } from '../../../../../../../data/validators'
import { selectHsOpenApi } from '../../../../../../../api/openapi'
import { Isztar4Service } from '../../../../../../../services/isztar4.service'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['logistiko_celny.manage'] },
}

export const openApi = selectHsOpenApi

export async function POST(req: Request, context: { params: Record<string, string> }) {
  const auth = await getAuthFromRequest(req)
  if (!auth?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const shipmentId = context.params.id
  const lineNumber = parseInt(context.params.n, 10)

  if (isNaN(lineNumber)) {
    return NextResponse.json({ error: 'Invalid line number' }, { status: 400 })
  }

  const body = await req.json()
  const parseResult = selectHsCodeSchema.safeParse(body)
  if (!parseResult.success) {
    return NextResponse.json({ error: 'Invalid input', details: parseResult.error.issues }, { status: 400 })
  }

  let { hsCode, description, dutyRate } = parseResult.data
  const { enrich } = parseResult.data

  // If enrich flag is set, look up the code in ISZTAR4 for description and duty rate
  if (enrich) {
    const isztar4Service = new Isztar4Service()
    const enriched = await isztar4Service.enrichFromIsztar4(hsCode)
    if (enriched.valid) {
      description = enriched.description
      dutyRate = enriched.dutyAmount ?? dutyRate
    }
  }

  const { resolve } = await createRequestContainer()
  const em = resolve('em') as EntityManager

  const findFilter: Record<string, unknown> = {
    id: shipmentId,
    tenantId: auth.tenantId,
  }
  if (auth.orgId) findFilter.organizationId = auth.orgId

  const shipment = await em.findOne(CustomsShipment, findFilter)

  if (!shipment) {
    return NextResponse.json({ error: 'Shipment not found' }, { status: 404 })
  }

  const classification = await em.findOne(HsClassification, {
    shipment,
    lineNumber,
  })

  if (!classification) {
    return NextResponse.json({ error: 'Classification not found for this line' }, { status: 404 })
  }

  classification.selectedHsCode = hsCode
  classification.selectedDescription = description ?? null
  classification.selectedDutyRate = dutyRate ?? null
  classification.selectedAt = new Date()

  await em.flush()

  return NextResponse.json({ ok: true })
}
