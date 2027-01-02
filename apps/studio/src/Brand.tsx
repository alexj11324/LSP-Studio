import base from '../AppIcon.icon/Assets/Base.svg'
import middle from '../AppIcon.icon/Assets/Middle.svg'
import top from '../AppIcon.icon/Assets/Top.svg'

export function Mark() {
  return (
    <span className="mark" aria-hidden="true">
      {[base, middle, top].map((src) => (
        <img key={src} src={src} alt="" />
      ))}
    </span>
  )
}
