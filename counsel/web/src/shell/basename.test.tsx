// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { routerBasename } from './basename'

describe('어드민 주소 앞부분', () => {
  it.each(['/admin', '/admin/'])('%s 로 들어와도 첫 화면이 열린다', (path) => {
    window.history.replaceState(null, '', path)
    render(<BrowserRouter basename={routerBasename('/admin/')}><Routes><Route path="/" element={<p>{`첫 화면 ${path}`}</p>} /></Routes></BrowserRouter>)
    expect(screen.getByText(`첫 화면 ${path}`)).toBeTruthy()
  })
  it('로컬에서는 그대로 / 를 쓴다', () => expect(routerBasename('/')).toBe('/'))
})
