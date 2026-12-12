@echo off
title Agente de impressao TTBurger
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias...
  call npm install --omit=dev
)
:loop
node --env-file=.env agente.mjs
echo O agente parou. Reiniciando em 5 segundos...
timeout /t 5 >nul
goto loop
