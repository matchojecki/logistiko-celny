import { GoogleGenerativeAI } from '@google/generative-ai'
import type { HsSuggestion, Isztar4EnrichedResult, ProductLine } from '../data/entities'

const ISZTAR4_BASE_URL = 'https://ext-isztar4.mf.gov.pl/tariff/rest'

const HS_SYSTEM_INSTRUCTION = `You are an EU customs classification expert specializing
in the Combined Nomenclature (CN). Return ONLY a valid JSON array.`

export class Isztar4Service {
  private genAI: GoogleGenerativeAI | null = null
  private lastError: string | null = null

  private getGenAI(): GoogleGenerativeAI {
    if (!this.genAI) {
      const apiKey = process.env.GEMINI_API_KEY
      if (!apiKey) {
        throw new Error('GEMINI_API_KEY environment variable is not set')
      }
      this.genAI = new GoogleGenerativeAI(apiKey)
    }
    return this.genAI
  }

  async suggestHsCodes(productLine: ProductLine): Promise<HsSuggestion[]> {
    try {
      const model = this.getGenAI().getGenerativeModel({
        model: 'gemini-3.1-flash-lite-preview',
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
          maxOutputTokens: 8192,
        },
        systemInstruction: HS_SYSTEM_INSTRUCTION,
      })

      const prompt = `Product: "${productLine.description}"
Model: "${productLine.model ?? 'N/A'}"
Country of origin: "${productLine.countryOfOrigin ?? 'N/A'}"
HS code declared by exporter (if any): "${productLine.hsCodeFromInvoice ?? 'none'}"

Suggest exactly 5 plausible 10-digit CN codes (pad with trailing zeros).
If exporter declared a code, include it as the first suggestion with high confidence.

[
  {
    "hsCode": "XXXXXXXXXX",
    "description": "what this code covers",
    "reasoning": "why this fits",
    "confidence": "high" | "medium" | "low"
  }
]`

      console.log(`[logistiko_celny] Suggesting HS codes for: "${productLine.description}"`)
      const result = await model.generateContent([{ text: prompt }])
      const responseText = result.response.text()
      const suggestions = JSON.parse(responseText) as HsSuggestion[]
      console.log(`[logistiko_celny] Got ${suggestions.length} HS suggestions for: "${productLine.description}"`)
      this.lastError = null
      return suggestions
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error('[logistiko_celny] Failed to suggest HS codes for:', productLine.description, '— Error:', message)
      this.lastError = message
      return []
    }
  }

  async enrichFromIsztar4(hsCode: string, date?: string): Promise<Isztar4EnrichedResult> {
    const paddedCode = hsCode.replace(/\s/g, '').padEnd(10, '0')
    const queryDate = date ?? new Date().toISOString().split('T')[0]
    const url = `${ISZTAR4_BASE_URL}/goods-nomenclature/measures?nomenclatureCode=${paddedCode}&date=${queryDate}&language=EN`

    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10000),
      })

      if (!response.ok) {
        return {
          code: paddedCode,
          description: '',
          valid: false,
        }
      }

      const data = await response.json()

      const description = data?.nomenclature?.description ?? ''
      const supplementaryUnit = data?.nomenclature?.supplementaryUnit ?? undefined

      let dutyAmount: string | undefined
      if (Array.isArray(data?.tariffMeasures)) {
        const ergaOmnesMeasure = data.tariffMeasures.find(
          (measure: Record<string, unknown>) => {
            const country = measure.country as Record<string, unknown> | undefined
            return country?.code === 'ERGA OMNES'
          },
        )
        if (ergaOmnesMeasure) {
          dutyAmount = String(ergaOmnesMeasure.dutyAmount ?? '')
        }
      }

      const nonTariffMeasures: string[] = []
      if (Array.isArray(data?.nonTariffMeasures)) {
        const seen = new Set<string>()
        for (const measure of data.nonTariffMeasures) {
          if (measure.description && !seen.has(measure.description)) {
            seen.add(measure.description)
            nonTariffMeasures.push(String(measure.description))
          }
        }
      }

      return {
        code: paddedCode,
        description: description || '',
        dutyAmount: dutyAmount || undefined,
        supplementaryUnit: supplementaryUnit || undefined,
        nonTariffMeasures: nonTariffMeasures.length > 0 ? nonTariffMeasures : undefined,
        valid: description.length > 0,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`[logistiko_celny] ISZTAR4 lookup failed for ${paddedCode}:`, message)
      return {
        code: paddedCode,
        description: '',
        valid: false,
      }
    }
  }

  async classifyProductLine(
    productLine: ProductLine,
    date?: string,
  ): Promise<{ suggestions: HsSuggestion[]; enriched: Isztar4EnrichedResult[]; error?: string }> {
    const suggestions = await this.suggestHsCodes(productLine)

    if (suggestions.length === 0) {
      return { suggestions: [], enriched: [], error: this.lastError ?? 'No suggestions returned' }
    }

    // Enrich all suggestions from ISZTAR4 in parallel
    const enriched = await Promise.all(
      suggestions.map((suggestion) => this.enrichFromIsztar4(suggestion.hsCode, date)),
    )

    return { suggestions, enriched }
  }
}
