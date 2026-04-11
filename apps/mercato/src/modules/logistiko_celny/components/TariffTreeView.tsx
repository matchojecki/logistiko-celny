"use client"
import * as React from 'react'

interface TariffTreeNode {
  code?: string
  description: string
  children?: TariffTreeNode[]
}

interface TariffTreePath {
  chapterCode: string
  chapterDescription: string
  headingCode: string
  headingDescription: string
  leafCode: string
  leafDescription: string
  reasoning: string
  alternativeHeadings?: { code: string; description: string; note: string }[]
}

interface TariffTreeViewProps {
  tree: TariffTreeNode
  aiPath: TariffTreePath | null
  selectedHsCode: string | null
  onSelectCode: (code: string, description: string) => void
  selecting: boolean
}

// Check if any node in the subtree has the given code
function subtreeContainsCode(node: TariffTreeNode, targetCode: string): boolean {
  if (node.code === targetCode) return true
  if (node.children) {
    for (const child of node.children) {
      if (subtreeContainsCode(child, targetCode)) return true
    }
  }
  return false
}

function isOnAiPath(node: TariffTreeNode, aiPath: TariffTreePath | null): boolean {
  if (!aiPath) return false
  const code = node.code ?? ''
  if (code) {
    // Node has a code — check if it's a prefix of the AI leaf code or the leaf itself
    return aiPath.leafCode.startsWith(code)
  }
  // Description-only node — it's on the path if any descendant contains the AI leaf code
  return subtreeContainsCode(node, aiPath.leafCode)
}

function isAlternativeHeading(node: TariffTreeNode, aiPath: TariffTreePath | null): boolean {
  if (!aiPath?.alternativeHeadings) return false
  const code = node.code ?? ''
  if (code.length !== 4) return false
  return aiPath.alternativeHeadings.some((alt) => alt.code === code)
}

function getAlternativeNote(code: string, aiPath: TariffTreePath | null): string | null {
  if (!aiPath?.alternativeHeadings) return null
  const alt = aiPath.alternativeHeadings.find((a) => a.code === code)
  return alt?.note ?? null
}

function shouldAutoExpand(node: TariffTreeNode, aiPath: TariffTreePath | null, selectedHsCode: string | null): boolean {
  // Auto-expand to reveal the AI pick
  if (aiPath && subtreeContainsCode(node, aiPath.leafCode)) return true
  // Auto-expand alternative headings
  if (isAlternativeHeading(node, aiPath)) return true
  // Auto-expand to reveal the user-selected code (manual or from tree)
  if (selectedHsCode && subtreeContainsCode(node, selectedHsCode)) return true
  return false
}

function TreeNode({
  node,
  aiPath,
  selectedHsCode,
  onSelectCode,
  selecting,
  depth,
}: {
  node: TariffTreeNode
  aiPath: TariffTreePath | null
  selectedHsCode: string | null
  onSelectCode: (code: string, description: string) => void
  selecting: boolean
  depth: number
}) {
  const onPath = isOnAiPath(node, aiPath)
  const isAlt = isAlternativeHeading(node, aiPath)
  const autoExpand = shouldAutoExpand(node, aiPath, selectedHsCode)
  const [expanded, setExpanded] = React.useState(autoExpand)
  const code = node.code ?? ''
  const hasChildren = !!node.children?.length
  const isLeaf = code.length === 10
  const isSelected = selectedHsCode === code
  const isAiChoice = aiPath?.leafCode === code
  const isOnSelectedPath = selectedHsCode ? subtreeContainsCode(node, selectedHsCode) : false

  // When selectedHsCode changes, expand ancestors of the newly selected code
  React.useEffect(() => {
    if (selectedHsCode && hasChildren && subtreeContainsCode(node, selectedHsCode)) {
      setExpanded(true)
    }
  }, [selectedHsCode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Don't render the root section node's description as a tree node — just render its children
  if (depth === 0 && !code) {
    return (
      <>
        {node.children?.map((child, index) => (
          <TreeNode
            key={child.code ?? index}
            node={child}
            aiPath={aiPath}
            selectedHsCode={selectedHsCode}
            onSelectCode={onSelectCode}
            selecting={selecting}
            depth={depth + 1}
          />
        ))}
      </>
    )
  }

  const borderClass = isAiChoice
    ? 'border-l-2 border-green-500'
    : isSelected
      ? 'border-l-2 border-blue-500'
      : onPath
        ? 'border-l-2 border-green-500/40'
        : isAlt
          ? 'border-l-2 border-amber-500/40'
          : isOnSelectedPath && !onPath
            ? 'border-l-2 border-blue-500/40'
            : depth > 1
              ? 'border-l border-border/40'
              : ''

  const bgClass = isAiChoice
    ? 'bg-green-500/10'
    : isSelected
      ? 'bg-blue-500/15'
      : ''

  return (
    <div className={`${borderClass} ${depth > 0 ? 'ml-4' : ''}`}>
      <div
        className={`flex items-start gap-2 py-1 px-2 rounded ${bgClass} ${hasChildren ? 'cursor-pointer hover:bg-muted/30' : ''} ${isLeaf && !isSelected ? 'cursor-pointer hover:bg-muted/20' : ''}`}
        onClick={() => {
          if (hasChildren) {
            setExpanded(!expanded)
          } else if (isLeaf && !isSelected) {
            onSelectCode(code, node.description)
          }
        }}
      >
        {/* Expand/collapse indicator */}
        {hasChildren && (
          <span className="text-xs text-muted-foreground mt-0.5 w-3 shrink-0">
            {expanded ? '\u25BC' : '\u25B6'}
          </span>
        )}
        {!hasChildren && <span className="w-3 shrink-0" />}

        {/* Code badge */}
        {code && (
          <span
            className={`font-mono text-xs px-1.5 py-0.5 rounded shrink-0 ${
              isAiChoice
                ? 'bg-green-500/20 text-green-300 font-bold'
                : isSelected
                  ? 'bg-blue-500/20 text-blue-300 font-bold'
                  : onPath
                    ? 'bg-green-500/10 text-green-300/80'
                    : isAlt
                      ? 'bg-amber-500/10 text-amber-300/80'
                      : 'bg-muted text-muted-foreground'
            }`}
          >
            {code}
          </span>
        )}

        {/* Description */}
        <span
          className={`text-xs flex-1 ${
            isAiChoice
              ? 'text-green-300 font-medium'
              : onPath
                ? 'text-foreground/90'
                : isAlt
                  ? 'text-amber-300/90'
                  : 'text-muted-foreground'
          }`}
        >
          {node.description}
        </span>

        {/* Indicators */}
        {isAiChoice && (
          <span className="text-xs bg-green-500/20 text-green-300 px-1.5 py-0.5 rounded shrink-0">
            AI pick
          </span>
        )}
        {isAlt && (
          <span className="text-xs bg-amber-500/15 text-amber-300/80 px-1.5 py-0.5 rounded shrink-0">
            considered
          </span>
        )}
        {isSelected && (
          <span className="text-xs bg-blue-500/20 text-blue-300 px-1.5 py-0.5 rounded font-medium shrink-0">&#10003; Selected</span>
        )}
        {isLeaf && !isSelected && !isAiChoice && (
          <button
            onClick={(event) => {
              event.stopPropagation()
              onSelectCode(code, node.description)
            }}
            disabled={selecting}
            className="text-xs border border-border rounded px-1.5 py-0.5 hover:bg-muted text-foreground disabled:opacity-50 shrink-0"
          >
            Select
          </button>
        )}
        {isLeaf && isAiChoice && !isSelected && (
          <button
            onClick={(event) => {
              event.stopPropagation()
              onSelectCode(code, node.description)
            }}
            disabled={selecting}
            className="text-xs bg-green-600 text-white rounded px-1.5 py-0.5 hover:bg-green-700 disabled:opacity-50 shrink-0"
          >
            Select
          </button>
        )}
      </div>

      {/* Alternative heading note */}
      {isAlt && expanded && (
        <div className="ml-9 px-2 pb-1">
          <span className="text-xs text-amber-300/60 italic">
            {getAlternativeNote(code, aiPath)}
          </span>
        </div>
      )}

      {/* Children */}
      {expanded && hasChildren && (
        <div className="pb-0.5">
          {node.children!.map((child, index) => (
            <TreeNode
              key={child.code ?? index}
              node={child}
              aiPath={aiPath}
              selectedHsCode={selectedHsCode}
              onSelectCode={onSelectCode}
              selecting={selecting}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default function TariffTreeView({
  tree,
  aiPath,
  selectedHsCode,
  onSelectCode,
  selecting,
}: TariffTreeViewProps) {
  return (
    <div className="space-y-2">
      {/* Disclaimer */}
      <div className="rounded border border-blue-500/20 bg-blue-500/5 px-3 py-2">
        <p className="text-xs text-blue-300">
          AI highlights a path through the official EU Combined Nomenclature tree.
          The highlighted code is a suggestion — review alternatives and make the final classification decision.
        </p>
      </div>

      {/* AI reasoning */}
      {aiPath && (
        <div className="rounded border border-green-500/20 bg-green-500/5 px-3 py-2">
          <div className="text-xs font-medium text-green-300 mb-1">AI reasoning:</div>
          <p className="text-xs text-green-300/80">{aiPath.reasoning}</p>
          <div className="flex items-center gap-4 mt-1.5 text-xs text-muted-foreground">
            <span>Chapter: <span className="font-mono text-green-300/70">{aiPath.chapterCode}</span></span>
            <span>Heading: <span className="font-mono text-green-300/70">{aiPath.headingCode}</span></span>
            <span>Code: <span className="font-mono text-green-300/70">{aiPath.leafCode}</span></span>
          </div>
        </div>
      )}

      {/* Tree */}
      <div className="rounded border border-border bg-card overflow-hidden">
        <div className="px-3 py-2 border-b border-border bg-muted/20">
          <span className="text-xs font-medium text-foreground">Tariff Tree — Chapter {aiPath?.chapterCode ?? '?'}</span>
          <span className="text-xs text-muted-foreground ml-2">
            (click headings to expand, click 10-digit codes to select)
          </span>
        </div>
        <div className="px-2 py-1 max-h-[500px] overflow-y-auto">
          <TreeNode
            node={tree}
            aiPath={aiPath}
            selectedHsCode={selectedHsCode}
            onSelectCode={onSelectCode}
            selecting={selecting}
            depth={0}
          />
        </div>
      </div>
    </div>
  )
}
