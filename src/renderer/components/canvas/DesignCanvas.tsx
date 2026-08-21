import { FC, useEffect, useRef, useState, useCallback } from "react"
import { Canvas as FabricCanvas, FabricObject, Rect, Ellipse, Line, IText, FabricImage } from "fabric"
import { v4 as uuidv4 } from "uuid"
import { useCanvasStore, useToolStore, useHistoryStore, useGridStore, snapToGrid, CanvasObject } from "../../stores"

declare module "fabric" {
  interface FabricObject {
    customId?: string
  }
}

export const DesignCanvas: FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const fabricRef = useRef<FabricCanvas | null>(null)
  const [isReady, setIsReady] = useState(false)

  const { activeTool, setActiveTool } = useToolStore()
  const { selectedIds, objects, zoom, panX, panY, addObject, updateObject, deleteObject, setSelection, clearSelection, setZoom, setPan, setCanvasInstance } = useCanvasStore()
  const { pushEntry } = useHistoryStore()
  const { showGrid, snapToGrid: snapEnabled, gridSize, gridColor } = useGridStore()

  useEffect(() => {
    if (!canvasRef.current || !containerRef.current) return
    const container = containerRef.current
    const canvas = new FabricCanvas(canvasRef.current, {
      width: container.clientWidth,
      height: container.clientHeight,
      backgroundColor: "#262626",
      selection: true,
      preserveObjectStacking: true,
    })
    fabricRef.current = canvas
    setCanvasInstance(canvas)
    setIsReady(true)
    const resizeObserver = new ResizeObserver(() => {
      canvas.setDimensions({ width: container.clientWidth, height: container.clientHeight })
      canvas.renderAll()
    })
    resizeObserver.observe(container)
    return () => { resizeObserver.disconnect(); canvas.dispose(); fabricRef.current = null; setCanvasInstance(null) }
  }, [])

  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return
    const handleSelection = () => {
      const ids = canvas.getActiveObjects().map((obj) => obj.customId).filter((id): id is string => !!id)
      setSelection(ids)
    }
    const handleSelectionCleared = () => clearSelection()
    canvas.on("selection:created", handleSelection)
    canvas.on("selection:updated", handleSelection)
    canvas.on("selection:cleared", handleSelectionCleared)
    return () => { canvas.off("selection:created", handleSelection); canvas.off("selection:updated", handleSelection); canvas.off("selection:cleared", handleSelectionCleared) }
  }, [isReady, setSelection, clearSelection])

  // Snap to grid during movement
  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return

    const handleObjectMoving = (e: { target?: FabricObject }) => {
      const obj = e.target
      if (!obj || !snapEnabled) return

      const snappedLeft = snapToGrid(obj.left || 0, gridSize, snapEnabled)
      const snappedTop = snapToGrid(obj.top || 0, gridSize, snapEnabled)

      obj.set({ left: snappedLeft, top: snappedTop })
    }

    canvas.on("object:moving", handleObjectMoving)
    return () => { canvas.off("object:moving", handleObjectMoving) }
  }, [isReady, snapEnabled, gridSize])

  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return
    const handleObjectModified = (e: { target?: FabricObject }) => {
      const obj = e.target
      if (!obj || !obj.customId) return

      // Apply final snap if enabled
      if (snapEnabled) {
        obj.set({
          left: snapToGrid(obj.left || 0, gridSize, snapEnabled),
          top: snapToGrid(obj.top || 0, gridSize, snapEnabled)
        })
        canvas.renderAll()
      }

      // Get previous state before update
      const prevObj = objects.get(obj.customId)
      const newState = {
        x: obj.left || 0,
        y: obj.top || 0,
        width: (obj.width || 0) * (obj.scaleX || 1),
        height: (obj.height || 0) * (obj.scaleY || 1),
        rotation: obj.angle || 0
      }

      // Record history entry
      if (prevObj) {
        pushEntry({
          type: 'update',
          objectId: obj.customId,
          previousState: { x: prevObj.x, y: prevObj.y, width: prevObj.width, height: prevObj.height, rotation: prevObj.rotation },
          newState
        })
      }

      updateObject(obj.customId, newState)
    }
    canvas.on("object:modified", handleObjectModified)
    return () => { canvas.off("object:modified", handleObjectModified) }
  }, [isReady, updateObject, objects, pushEntry, snapEnabled, gridSize])

  useEffect(() => { const canvas = fabricRef.current; if (!canvas || !isReady) return; canvas.setZoom(zoom); canvas.renderAll() }, [zoom, isReady])
  useEffect(() => { const canvas = fabricRef.current; if (!canvas || !isReady) return; canvas.absolutePan({ x: -panX, y: -panY }); canvas.renderAll() }, [panX, panY, isReady])

  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return
    const handleWheel = (opt: { e: WheelEvent }) => {
      opt.e.preventDefault(); opt.e.stopPropagation()
      if (opt.e.ctrlKey || opt.e.metaKey) { let nz = zoom * (1 - opt.e.deltaY / 500); setZoom(Math.max(0.1, Math.min(10, nz))) }
      else { setPan(panX - opt.e.deltaX, panY - opt.e.deltaY) }
    }
    canvas.on("mouse:wheel", handleWheel)
    return () => { canvas.off("mouse:wheel", handleWheel) }
  }, [isReady, zoom, panX, panY, setZoom, setPan])

  // Drawing mode based on active tool
  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return

    let isDrawing = false
    let startX = 0
    let startY = 0
    let currentShape: FabricObject | null = null

    const handleMouseDown = (opt: { e: MouseEvent; pointer?: { x: number; y: number } }) => {
      if (activeTool === "select" || activeTool === "pan") return
      if (!opt.pointer) return

      isDrawing = true
      startX = opt.pointer.x
      startY = opt.pointer.y

      const id = uuidv4()
      const baseProps = {
        left: startX,
        top: startY,
        fill: "#3b82f6",
        stroke: "#1d4ed8",
        strokeWidth: 1,
        originX: "left" as const,
        originY: "top" as const,
      }

      switch (activeTool) {
        case "rectangle":
        case "frame":
          currentShape = new Rect({
            ...baseProps,
            width: 1,
            height: 1,
            fill: activeTool === "frame" ? "transparent" : baseProps.fill,
          })
          break
        case "ellipse":
          currentShape = new Ellipse({ ...baseProps, rx: 1, ry: 1 })
          break
        case "line":
          currentShape = new Line([startX, startY, startX, startY], { stroke: baseProps.stroke, strokeWidth: 2 })
          break
        case "text": {
          const text = new IText("Text", { ...baseProps, fontSize: 24, fill: "#ffffff" })
          text.customId = id
          canvas.add(text)
          canvas.setActiveObject(text)
          text.enterEditing()
          const newTextObj: CanvasObject = { id, type: "text", name: "Text", x: startX, y: startY, width: text.width || 100, height: text.height || 30, rotation: 0, fill: "#ffffff", stroke: "transparent", strokeWidth: 0, opacity: 1, visible: true, locked: false }
          addObject(newTextObj)
          pushEntry({ type: 'add', objects: [newTextObj] })
          setActiveTool("select")
          return
        }
      }

      if (currentShape) {
        currentShape.customId = id
        canvas.add(currentShape)
        canvas.renderAll()
      }
    }

    const handleMouseMove = (opt: { e: MouseEvent; pointer?: { x: number; y: number } }) => {
      if (!isDrawing || !currentShape || !opt.pointer) return
      const w = opt.pointer.x - startX
      const h = opt.pointer.y - startY

      if (currentShape instanceof Rect) {
        currentShape.set({ width: Math.abs(w), height: Math.abs(h), left: w > 0 ? startX : opt.pointer.x, top: h > 0 ? startY : opt.pointer.y })
      } else if (currentShape instanceof Ellipse) {
        currentShape.set({ rx: Math.abs(w) / 2, ry: Math.abs(h) / 2, left: w > 0 ? startX : opt.pointer.x, top: h > 0 ? startY : opt.pointer.y })
      } else if (currentShape instanceof Line) {
        currentShape.set({ x2: opt.pointer.x, y2: opt.pointer.y })
      }
      canvas.renderAll()
    }

    const handleMouseUp = () => {
      if (!isDrawing || !currentShape) return
      isDrawing = false
      const id = currentShape.customId!

      let objType: CanvasObject["type"] = "rectangle"
      let name = "Rectangle"
      if (currentShape instanceof Ellipse) { objType = "ellipse"; name = "Ellipse" }
      else if (currentShape instanceof Line) { objType = "line"; name = "Line" }
      else if (activeTool === "frame") { objType = "frame"; name = "Frame" }

      const newObj: CanvasObject = {
        id, type: objType, name,
        x: currentShape.left || 0,
        y: currentShape.top || 0,
        width: (currentShape.width || 0) * (currentShape.scaleX || 1),
        height: (currentShape.height || 0) * (currentShape.scaleY || 1),
        rotation: 0,
        fill: (currentShape.fill as string) || "#3b82f6",
        stroke: (currentShape.stroke as string) || "#1d4ed8",
        strokeWidth: currentShape.strokeWidth || 1,
        opacity: 1, visible: true, locked: false,
      }
      addObject(newObj)
      pushEntry({ type: 'add', objects: [newObj] })

      canvas.setActiveObject(currentShape)
      currentShape = null
      setActiveTool("select")
    }

    canvas.on("mouse:down", handleMouseDown)
    canvas.on("mouse:move", handleMouseMove)
    canvas.on("mouse:up", handleMouseUp)
    return () => { canvas.off("mouse:down", handleMouseDown); canvas.off("mouse:move", handleMouseMove); canvas.off("mouse:up", handleMouseUp) }
  }, [isReady, activeTool, addObject, setActiveTool, pushEntry])

  // Pan tool
  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return

    let isPanning = false
    let lastX = 0
    let lastY = 0

    const handleMouseDown = (opt: { e: MouseEvent }) => {
      if (activeTool !== "pan") return
      isPanning = true
      lastX = opt.e.clientX
      lastY = opt.e.clientY
      canvas.setCursor("grabbing")
    }

    const handleMouseMove = (opt: { e: MouseEvent }) => {
      if (!isPanning) return
      setPan(panX + opt.e.clientX - lastX, panY + opt.e.clientY - lastY)
      lastX = opt.e.clientX
      lastY = opt.e.clientY
    }

    const handleMouseUp = () => {
      isPanning = false
      if (activeTool === "pan") canvas.setCursor("grab")
    }

    if (activeTool === "pan") { canvas.setCursor("grab"); canvas.selection = false }
    else { canvas.setCursor("default"); canvas.selection = true }

    canvas.on("mouse:down", handleMouseDown)
    canvas.on("mouse:move", handleMouseMove)
    canvas.on("mouse:up", handleMouseUp)
    return () => { canvas.off("mouse:down", handleMouseDown); canvas.off("mouse:move", handleMouseMove); canvas.off("mouse:up", handleMouseUp) }
  }, [isReady, activeTool, panX, panY, setPan])

  // Sync selection from store to canvas
  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return
    const canvasObjects = canvas.getObjects()
    const toSelect = canvasObjects.filter((obj) => obj.customId && selectedIds.includes(obj.customId))
    if (toSelect.length === 0) canvas.discardActiveObject()
    else if (toSelect.length === 1) canvas.setActiveObject(toSelect[0])
    canvas.renderAll()
  }, [selectedIds, isReady])

  // Sync objects from store to canvas (for programmatically added objects like from AI)
  useEffect(() => {
    const canvas = fabricRef.current
    if (!canvas || !isReady) return

    const unsubscribe = useCanvasStore.subscribe((state, prevState) => {
      // Convert Maps to arrays for comparison
      const currentObjects = Array.from(state.objects.values())
      const prevObjects = Array.from(prevState.objects.values())
      const prevIds = new Set(prevObjects.map((o) => o.id))
      const currentIds = new Set(currentObjects.map((o) => o.id))

      // Find new objects
      const newObjects = currentObjects.filter((obj) => !prevIds.has(obj.id))

      newObjects.forEach((obj) => {
        // Check if object already exists on canvas
        const exists = canvas.getObjects().some((fo) => fo.customId === obj.id)
        if (exists) return

        let fabricObj: FabricObject | null = null

        switch (obj.type) {
          case "rectangle":
          case "frame":
            fabricObj = new Rect({
              left: obj.x,
              top: obj.y,
              width: obj.width,
              height: obj.height,
              fill: obj.type === "frame" ? "transparent" : obj.fill,
              stroke: obj.stroke,
              strokeWidth: obj.strokeWidth,
              angle: obj.rotation,
              opacity: obj.opacity,
            })
            break
          case "ellipse":
            fabricObj = new Ellipse({
              left: obj.x,
              top: obj.y,
              rx: obj.width / 2,
              ry: obj.height / 2,
              fill: obj.fill,
              stroke: obj.stroke,
              strokeWidth: obj.strokeWidth,
              angle: obj.rotation,
              opacity: obj.opacity,
            })
            break
          case "line":
            fabricObj = new Line([obj.x, obj.y, obj.x + obj.width, obj.y + obj.height], {
              stroke: obj.stroke,
              strokeWidth: obj.strokeWidth || 2,
              angle: obj.rotation,
              opacity: obj.opacity,
            })
            break
          case "text":
            fabricObj = new IText(obj.name || "Text", {
              left: obj.x,
              top: obj.y,
              fontSize: 24,
              fill: obj.fill,
              angle: obj.rotation,
              opacity: obj.opacity,
            })
            break
          case "image":
            if (obj.src) {
              // Load image asynchronously
              FabricImage.fromURL(obj.src, { crossOrigin: 'anonymous' }).then((img) => {
                img.set({
                  left: obj.x,
                  top: obj.y,
                  scaleX: obj.width / (img.width || obj.width),
                  scaleY: obj.height / (img.height || obj.height),
                  angle: obj.rotation,
                  opacity: obj.opacity,
                })
                img.customId = obj.id
                canvas.add(img)
                canvas.renderAll()
              }).catch((err) => console.error('Failed to load image:', err))
            }
            return // Don't add synchronously for images
        }

        if (fabricObj) {
          fabricObj.customId = obj.id
          canvas.add(fabricObj)
        }
      })

      // Handle deleted objects
      const deletedIds = prevObjects.filter((obj) => !currentIds.has(obj.id)).map((obj) => obj.id)

      if (deletedIds.length > 0) {
        canvas.getObjects().forEach((fo) => {
          if (fo.customId && deletedIds.includes(fo.customId)) {
            canvas.remove(fo)
          }
        })
      }

      if (newObjects.length > 0 || deletedIds.length > 0) {
        canvas.renderAll()
      }
    })

    return () => unsubscribe()
  }, [isReady])

  // Delete selected objects
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === "Delete" || e.key === "Backspace") {
        const canvas = fabricRef.current
        if (!canvas) return

        const objectsToDelete: CanvasObject[] = []
        canvas.getActiveObjects().forEach((obj) => {
          if (obj.customId) {
            const storeObj = objects.get(obj.customId)
            if (storeObj) {
              objectsToDelete.push(storeObj)
            }
            deleteObject(obj.customId)
          }
          canvas.remove(obj)
        })

        // Record deletion in history
        if (objectsToDelete.length > 0) {
          pushEntry({ type: 'delete', objects: objectsToDelete })
        }

        canvas.discardActiveObject()
        canvas.renderAll()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [objects, deleteObject, pushEntry])

  // Generate grid pattern CSS
  const gridPatternStyle = showGrid ? {
    backgroundImage: `
      linear-gradient(to right, ${gridColor} 1px, transparent 1px),
      linear-gradient(to bottom, ${gridColor} 1px, transparent 1px)
    `,
    backgroundSize: `${gridSize * zoom}px ${gridSize * zoom}px`,
    backgroundPosition: `${panX * zoom}px ${panY * zoom}px`,
  } : {}

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden">
      {/* Grid overlay */}
      {showGrid && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={gridPatternStyle}
        />
      )}
      <canvas ref={canvasRef} />
    </div>
  )
}
