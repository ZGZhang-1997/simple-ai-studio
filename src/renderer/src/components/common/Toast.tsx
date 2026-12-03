import { useUi } from '../../store/uiStore'

export default function Toast(): React.JSX.Element | null {
  const toast = useUi((s) => s.toast)
  if (!toast) return null
  return (
    <div key={toast.id} className="toast">
      {toast.text}
    </div>
  )
}
