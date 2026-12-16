import { createContext, useContext } from 'react'

// อยู่ในหน้าต่างงานลอย → Header ของหน้าย่อยซ่อนตัว · ปุ่ม "ลอย" ไม่แสดงซ้ำ
export const FloatContext = createContext(false)
// หน้าที่ถูกเปิดอยู่ในหน้าต่างลอย (iframe ที่มี ?float=1) ก็นับด้วย
const IN_FLOAT_FRAME = typeof window !== 'undefined' && window.self !== window.top && window.location.hash.includes('float=1')
export const useInFloat = () => useContext(FloatContext) || IN_FLOAT_FRAME
