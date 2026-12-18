import React from 'react'
import {createRoot} from 'react-dom/client'
import '@fontsource/sora'
import '@fontsource/chakra-petch'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import './compact-chat.css'
import './agent-svg-avatar.css'
import App from './App'
import {RemoteGate} from './RemoteGate'

const container = document.getElementById('root')

const root = createRoot(container!)

root.render(
    <React.StrictMode>
        <RemoteGate>
            <App/>
        </RemoteGate>
    </React.StrictMode>
)
