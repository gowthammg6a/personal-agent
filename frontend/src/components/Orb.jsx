import {useEffect, useRef} from 'react'

// A rotating rippled surface, projected into depth-sorted ribbons of light.
// Nothing here depends on a network service or asks for microphone access.
export default function Orb({light}) {
  const ref = useRef()
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let frame, last = -100, time = 0
    const tau = Math.PI * 2
    const {sin,cos} = Math
    let seed = 219
    const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
    const stars = Array.from({length:420}, () => {
      const az = random() * tau, r = 140 + random() * 130
      return [cos(az)*r, sin(az)*r*0.76, random()**3, random()*tau]
    })
    function draw(t) {
      const s = canvas.width/560
      ctx.setTransform(s,0,0,s,canvas.width/2,canvas.height/2)
      ctx.clearRect(-280,-210,560,420)
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'
      for (const [x,y,a,p] of stars) {
        ctx.fillStyle = 'rgba('+(light?'82,62,196,':'164,178,255,')+(a*(0.42+0.22*sin(t+p)))+')'
        ctx.fillRect(x,y,0.55+a,0.55+a)
      }
      const angle = 0.42+0.13*sin(t*0.51)
      const ca=cos(angle), sa=sin(angle)
      ctx.rotate(-0.32+0.09*sin(t*0.68))
      const grad = ctx.createLinearGradient(-152,0,152,0)
      grad.addColorStop(0,light?'#1964e4':'#1f7bff')
      grad.addColorStop(0.24,light?'#4262e2':'#295aff')
      grad.addColorStop(0.53,light?'#5941e5':'#4c40f2')
      grad.addColorStop(0.8,light?'#8532ed':'#952dff')
      grad.addColorStop(1,light?'#9d2ce5':'#c557ff')
      ctx.strokeStyle = grad
      ctx.fillStyle = grad
      for (let i=0;i<=108;i++) {
        const lat = (i/108-0.5)*Math.PI
        const cl=cos(lat), sl=sin(lat)
        const bright = (0.5+0.5*cos(11*lat-0.3+t*0.46))**3
        ctx.beginPath()
        const dots=[]
        for (let j=0;j<=240;j++) {
          const u = j*tau/240
          const wav = sin(3*u+2.4*lat+t*0.65)+0.48*cos(5*u-4*lat-t*0.8)
          const radius = 145 + 11*wav*cl + 11*sin(4*lat+u+t*0.7)*cl
          const x = radius*cl*cos(u), z = radius*cl*sin(u)
          const y = 141*sl + cl*cl*(32*sin(2*u+3*lat+t*0.5)+9*wav)
          const py = y*ca-z*sa
          const depth = (z*ca+y*sa)/160
          if (j===0) ctx.moveTo(x,py)
          else ctx.lineTo(x,py)
          if (j%2===0 && depth> -0.3 && i%2===0) dots.push([x,py,depth])
        }
        ctx.lineWidth=0.58+bright*0.5
        ctx.globalAlpha=(light?0.32:0.28)+bright*0.33
        ctx.stroke()
        for (const [x,y,z] of dots) {
          const d=0.7+0.75*z+0.44*bright
          ctx.globalAlpha=0.45+0.33*z
          ctx.fillRect(x,y,d,d)
        }
      }
      ctx.globalAlpha=1
    }
    function paint(now) {
      if (now-last>48 && !document.hidden) {
        time += Math.min(now-last,80)*0.001
        draw(time)
        last=now
      }
      if (!motion.matches) frame=requestAnimationFrame(paint)
    }
    function start() {
      cancelAnimationFrame(frame)
      canvas.width=Math.round(560*Math.min(devicePixelRatio,2))
      canvas.height=canvas.width*0.75
      draw(time)
      if (!motion.matches) frame=requestAnimationFrame(paint)
    }
    start()
    motion.addEventListener('change',start)
    return () => { cancelAnimationFrame(frame); motion.removeEventListener('change',start) }
  },[light])
  return <div className="orb" aria-hidden="true"><canvas ref={ref} /></div>
}
